"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../jsx");
const code = fs.readFileSync(path.join(root,"sc-browser-ppro.jsx"),"utf8");

function bridge(inspectModules = false) {
    const context = {
        $: { fileName:path.join(root,"sc-browser-ppro.jsx"), writeln(){} },
        app: { projects:{numProjects:0}, project:{activeSequence:null} },
        Time:function(){this.ticks="0";this.seconds=0;},
        ExternalObject:function(){},
        File:function(p){this.fsName=p;this.exists=false;},
        Folder:function(p){this.fsName=p;this.exists=false;}
    };
    // The two internal classes below are absent from the public CEP API.
    // Expose the loaded Webpack modules at the end of the outer IIFE in this VM
    // only. No dependency on module IDs, minified function names or indentation.
    const end = code.lastIndexOf("}");
    const source = inspectModules ? code.slice(0,end) + ";$._loaded = __webpack_module_cache__;" + code.slice(end) : code;
    vm.runInNewContext(source, context, { filename:"sc-browser-ppro.jsx" });
    const plugin = context.$.sc_plugin;
    assert.ok(plugin);
    return { context, plugin, helpers:plugin.raw.helpers };
}

test("the complete Premiere bundle publishes every helper used by the host", () => {
    const { helpers } = bridge();
    const host = fs.readFileSync(path.join(root,"hostscript.jsx"),"utf8");
    // Static allowlist of call sites, checked against the running bundle's public API.
    const calls = Array.from(host.matchAll(/\bH\.([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)/g));
    assert.ok(calls.length > 0);
    for (const [,group,key] of calls) assert.ok(helpers[group]?.[key] != null, group + "." + key);
});

test("clip lookup bounds reads for a hit and a miss on a 400-clip track", () => {
    const { helpers:{ clipLocUtils } } = bridge();
    let reads = 0;
    const time = seconds => ({ seconds, ticks:String(seconds*254016000000) });
    const clips = Array.from({length:400}, (_,i) => ({
        nodeId:"clip"+i, mediaType:"Video", start:time(i), end:time(i+1)
    }));
    const track = { clips:new Proxy({numItems:clips.length}, {
        get(target, prop) {
            if (typeof prop === "string" && Number.isInteger(Number(prop))) {
                reads++;
                return clips[prop];
            }
            return target[prop];
        }
    }) };
    for (const [second,expected] of [[275,275],[275.5,null]]) {
        reads = 0;
        assert.equal(clipLocUtils.findClipIndexAtTime(track,time(second)),expected);
        assert.ok(reads > 0 && reads <= 12, "clip reads: " + reads);
    }
});

// JSX uses promises that settle synchronously inside Premiere transactions.
function settled(value) {
    return { then(done) {
        const result = done(value);
        return result?.then ? result : settled(result);
    } };
}

test("a live property edit skips refresh until commit, and actions update before returning", () => {
    const { plugin } = bridge();
    const editor = plugin.editorManager;
    const history = [];
    editor.getProperty = key => ({
        setValue(value) { history.push([key,value]); },
        callAction(action) { history.push(action); return settled(42); }
    });
    editor.getBoundHistory = () => ({ executeTransaction: fn => settled(fn()) });
    editor.currentSelectionEditor = { update() { history.push("update"); return settled(); } };
    plugin.raw.editor.setPropertyValue("scale",120,null,null,true);
    assert.deepEqual(history, [["scale",120]]);
    plugin.raw.editor.setPropertyValue("scale",125,null,null,false);
    assert.deepEqual(history, [["scale",120],["scale",125],"update"]);
    for (const action of ["apply","alignToPlayhead"]) {
        assert.equal(plugin.raw.editor.callPropertyAction("preset",action,{}),42);
        assert.deepEqual(history.slice(-2),[action,"update"]);
    }
});

test("selection push avoids duplicate callbacks and active edits refresh on project changes", () => {
    const { plugin, context } = bridge();
    const events = plugin.events;
    let refreshes = 0, projects = 0;
    events.openProjects.update = () => { projects++; };
    plugin.editorManager.updateSelectionEditor = () => { refreshes++; return settled(); };
    const projectChange = () => events.onProjectChanged({projectID:"example"});
    context.$._scSuppressHostEvents = true;
    events.onSelectionChanged();
    projectChange();
    assert.equal(projects,0);
    context.$._scSuppressHostEvents = false;
    context.$._scSelectionPushBound = true;
    events.onSelectionChanged();
    assert.equal(projects,0);
    projectChange();
    assert.equal(refreshes,0);
    context.$._scLastBuiltSig = "editing";
    projectChange();
    assert.equal(refreshes,1);
    context.$._scSelectionPushBound = false;
    events.onSelectionChanged();
    assert.equal(refreshes,2);
});

test("free-track discovery stops before unrelated tracks and leaves the other media type alone", () => {
    const { helpers } = bridge();
    const reads = [];
    const tracks = type => new Proxy({numTracks:300}, {
        get(target, key) {
            if (key === "numTracks") return target.numTracks;
            reads.push(type + key);
            return {clips:{numItems:0}, isLocked:()=>false};
        }
    });
    const seq = { videoTracks:tracks("v"), audioTracks:tracks("a") };
    assert.deepEqual(Array.from(helpers.trackUtils.getFreeTracks(seq,0,1,1,0,true)),[0,-1]);
    assert.deepEqual(reads,["v0"]);
});

test("normal scale and aspect ratio do not request QE or rename the clip", () => {
    const { helpers } = bridge();
    let writes = 0, queries = 0;
    const clip = {
        get name() { return "example"; },
        set name(_) { writes++; },
        components: { numItems:1, 0:{ matchName:"AE.ADBE Motion", properties:{1:{getValue:()=>100}} } }
    };
    const seq = { frameSizeHorizontal:1920, frameSizeVertical:1080 };
    helpers.clipLocUtils.getClip = () => clip;
    helpers.clipLocUtils.getQEClip = () => { queries++; return {}; };
    helpers.clipUtils.scaleClipsToCanvas(seq, [{}], [1920,1080]);
    assert.equal(writes,0);
    assert.equal(queries,0);
    helpers.clipUtils.scaleClipsToCanvas(seq, [{}], [800,800]);
    assert.equal(queries,1);
});

test("duration changes respect frame and asset limits and recognize a fresh wrapper with the same node ID", () => {
    const { context, helpers } = bridge(true);
    const modules = Object.values(context.$._loaded).map(m => m.exports);
    const { DurationProperty } = modules.find(m => m?.DurationProperty);
    const edits = [];
    const location = { type:helpers.clipLocUtils.ClipType.Video, trackIndex:0, clipIndex:0 };
    const sequence = {videoTracks:{ numTracks:1, 0:{ clips:{numItems:1,0:{nodeId:123}} } }};
    const prop = Object.assign(Object.create(DurationProperty.prototype), {
        spec:{frameDuration:1/25,maxDuration:3}, clip:{nodeId:"123",duration:{seconds:1}},
        sequence, clipLocation:location, history:{recordChange(seq,clip,index,change){edits.push(change.nextValue);}}
    });
    assert.equal(prop.getClipLocation(),location);
    prop.resizeClip(4);
    prop.resizeClip(-1);
    assert.deepEqual(edits,[3,1/25]);
});

test("active sequence in a single project avoids enumerating every sequence", () => {
    const { context } = bridge(true);
    const { findSequenceProjects } = Object.values(context.$._loaded).map(m => m.exports).find(m => m?.findSequenceProjects);
    const project = {activeSequence:{sequenceID:"4"}};
    context.app.project = project;
    let enumerated = false;
    context.app.projects = {numProjects:1,get 0(){ enumerated = true; return project; }};
    const matches = findSequenceProjects({sequenceID:4});
    assert.equal(matches.length,1);
    assert.equal(matches[0],project);
    assert.equal(enumerated,false);
});
