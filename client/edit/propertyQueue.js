"use strict";
window.SCPanelFactories.editQueue = function createEditQueue(panel) {
    const { HOST_CTX, escapeForExtendScript, evalHostScript } = panel.environment;

    // Single-in-flight coalescing Edit command queue: serializes set/endUndo/reset/action in strict chronological order
    let editQueueInFlight = false;
    const editQueue = [];

    function cancelPendingEditWrites() {
        while (editQueue.length > 0) {
            const item = editQueue.shift();
            for (let i = 0; i < item.resolvers.length; i++) {
                try { item.resolvers[i](null); } catch (_) {}
            }
        }
    }

    function pumpEditValueQueue() {
        if (editQueueInFlight || editQueue.length === 0) return;
        const item = editQueue.shift();
        editQueueInFlight = true;
        let script = "";
        let timeoutMs = 8000;
        if (item.kind === "set") {
            const jsonStr = escapeForExtendScript(JSON.stringify(item.val), "'");
            script = `scEditorSetValue('${escapeForExtendScript(item.propId, "'")}', '${jsonStr}', ${Boolean(item.relative)}, '${escapeForExtendScript(item.undoGroupId, "'")}', '', ${Boolean(item.liveDrag)})`;
        } else if (item.kind === "endUndo") {
            script = `scEditorEndUndoGroup('${escapeForExtendScript(item.undoGroupId, "'")}')`;
            timeoutMs = 4000;
        } else if (item.kind === "reset") {
            script = `scEditorReset('${escapeForExtendScript(item.propId, "'")}')`;
        } else if (item.kind === "action") {
            const pJson = escapeForExtendScript(JSON.stringify(item.params || {}), "'");
            script = `scEditorAction('${escapeForExtendScript(item.propId, "'")}', '${escapeForExtendScript(item.action, "'")}', '${pJson}')`;
        }
        evalHostScript(script, timeoutMs).then((raw) => {
            let out = raw;
            if (item.kind === "set") {
                try { out = JSON.parse(raw); } catch (_) {}
            }
            for (let i = 0; i < item.resolvers.length; i++) {
                try { item.resolvers[i](out); } catch (_) {}
            }
        }).catch(() => {
            for (let i = 0; i < item.resolvers.length; i++) {
                try { item.resolvers[i](null); } catch (_) {}
            }
        }).finally(() => {
            editQueueInFlight = false;
            pumpEditValueQueue();
        });
    }

    function setEditPropertyValue(propId, val, relative = false, undoGroupId = "", _propNameHint = "", liveDrag = false) {
        // After Effects lacks merged live undo groups; skip intermediate drag ticks so sliders never flood AE's undo stack
        if (HOST_CTX.isAfterEffects && liveDrag) {
            return Promise.resolve(null);
        }
        return new Promise((resolve) => {
            const key = String(propId);
            const rel = Boolean(relative);
            const uid = undoGroupId ? String(undoGroupId) : "";
            // Starting a new undo group supersedes only a trailing older endUndo (never splices past intermediate resets/sets)
            if (uid && editQueue.length > 0 && editQueue[editQueue.length - 1].kind === "endUndo" && editQueue[editQueue.length - 1].undoGroupId !== uid) {
                editQueue.pop();
            }
            let merged = false;
            for (let i = editQueue.length - 1; i >= 0; i--) {
                const q = editQueue[i];
                // Never coalesce across a preset action or undo boundary
                if (q.kind === "action" || q.kind === "endUndo") break;
                if (q.propId !== key) continue;
                if (q.kind === "set" && q.relative === rel && q.undoGroupId === uid) {
                    q.val = (rel && typeof q.val === "number" && typeof val === "number")
                        ? (q.val + val)
                        : val;
                    // Never downgrade an already-queued commit (false) back to liveDrag (true)
                    q.liveDrag = q.liveDrag && Boolean(liveDrag);
                    q.resolvers.push(resolve);
                    merged = true;
                }
                break;
            }
            if (!merged) {
                editQueue.push({
                    kind: "set",
                    propId: key,
                    val,
                    relative: rel,
                    undoGroupId: uid,
                    liveDrag: Boolean(liveDrag),
                    resolvers: [resolve]
                });
            }
            pumpEditValueQueue();
        });
    }

    function endEditUndoGroup(undoGroupId) {
        if (!undoGroupId || HOST_CTX.isAfterEffects) return;
        const uid = String(undoGroupId);
        const tail = editQueue.length > 0 ? editQueue[editQueue.length - 1] : null;
        if (tail && tail.kind === "endUndo" && tail.undoGroupId === uid) return;
        editQueue.push({ kind: "endUndo", undoGroupId: uid, resolvers: [] });
        pumpEditValueQueue();
    }

    function dropQueuedSetsForProp(propId) {
        const key = String(propId);
        for (let i = editQueue.length - 1; i >= 0; i--) {
            if (editQueue[i].kind === "set" && editQueue[i].propId === key) {
                const dropped = editQueue.splice(i, 1)[0];
                for (let j = 0; j < dropped.resolvers.length; j++) {
                    try { dropped.resolvers[j](null); } catch (_) {}
                }
            }
        }
    }

    function enqueueEditReset(propId) {
        dropQueuedSetsForProp(propId);
        return new Promise((resolve) => {
            editQueue.push({ kind: "reset", propId: String(propId), resolvers: [resolve] });
            pumpEditValueQueue();
        });
    }

    function resetEditPropertyValue(propId) {
        return enqueueEditReset(propId).then(() => panel.editor.refreshEditInspector(false));
    }

    function callEditPropertyAction(propId, action, params = {}) {
        if (action === "alignToPlayhead" || action === "apply") {
            dropQueuedSetsForProp(propId);
        }
        return new Promise((resolve) => {
            editQueue.push({ kind: "action", propId: String(propId), action: String(action), params, resolvers: [resolve] });
            pumpEditValueQueue();
        });
    }

    return {
        cancelPendingEditWrites, setEditPropertyValue, endEditUndoGroup, enqueueEditReset,
        resetEditPropertyValue, callEditPropertyAction,
        get editQueueInFlight() { return editQueueInFlight; }
    };
};
