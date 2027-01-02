(function() {
    var __webpack_modules__ = {
        8708: function(module) {
            var JSON = {};
            var rx_one = /^[\],:{}\s]*$/;
            var rx_two = /\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4})/g;
            var rx_three = /"[^"\\\n\r]*"|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?/g;
            var rx_four = /(?:^|:|,)(?:\s*\[)+/g;
            var rx_escapable = /[\\"\u0000-\u001f\u007f-\u009f\u00ad\u0600-\u0604\u070f\u17b4\u17b5\u200c-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]/g;
            var rx_dangerous = /[\u0000\u00ad\u0600-\u0604\u070f\u17b4\u17b5\u200c-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]/g;
            var gap;
            var indent;
            var meta;
            var rep;
            function quote(e) {
                rx_escapable.lastIndex = 0;
                return rx_escapable.test(e) ? '"' + e.replace(rx_escapable, function(e) {
                    var t = meta[e];
                    return typeof t === "string" ? t : "\\u" + ("0000" + e.charCodeAt(0).toString(16)).slice(-4);
                }) + '"' : '"' + e + '"';
            }
            function str(e, t) {
                var r;
                var n;
                var o;
                var i;
                var a = gap;
                var u;
                var s = t[e];
                if (s && typeof s === "object" && typeof s.toJSON === "function") {
                    s = s.toJSON(e);
                }
                if (typeof rep === "function") {
                    s = rep.call(t, e, s);
                }
                switch (typeof s) {
                  case "string":
                    return quote(s);

                  case "number":
                    return isFinite(s) ? String(s) : "null";

                  case "boolean":
                  case "null":
                    return String(s);

                  case "object":
                    if (!s) {
                        return "null";
                    }
                    gap += indent;
                    u = [];
                    if (Object.prototype.toString.apply(s) === "[object Array]") {
                        i = s.length;
                        for (r = 0; r < i; r += 1) {
                            u[r] = str(r, s) || "null";
                        }
                        o = u.length === 0 ? "[]" : (gap ? "[\n" + gap + u.join(",\n" + gap) + "\n" + a + "]" : "[" + u.join(",") + "]");
                        gap = a;
                        return o;
                    }
                    if (rep && typeof rep === "object") {
                        i = rep.length;
                        for (r = 0; r < i; r += 1) {
                            if (typeof rep[r] === "string") {
                                n = rep[r];
                                o = str(n, s);
                                if (o) {
                                    u.push(quote(n) + (gap ? ": " : ":") + o);
                                }
                            }
                        }
                    } else {
                        for (n in s) {
                            if (Object.prototype.hasOwnProperty.call(s, n)) {
                                o = str(n, s);
                                if (o) {
                                    u.push(quote(n) + (gap ? ": " : ":") + o);
                                }
                            }
                        }
                    }
                    o = u.length === 0 ? "{}" : (gap ? "{\n" + gap + u.join(",\n" + gap) + "\n" + a + "}" : "{" + u.join(",") + "}");
                    gap = a;
                    return o;
                }
            }
            meta = {
                "\b": "\\b",
                "\t": "\\t",
                "\n": "\\n",
                "\f": "\\f",
                "\r": "\\r",
                '"': '\\"',
                "\\": "\\\\"
            };
            JSON.stringify = function(e, t, r) {
                var n;
                gap = "";
                indent = "";
                if (typeof r === "number") {
                    for (n = 0; n < r; n += 1) {
                        indent += " ";
                    }
                } else if (typeof r === "string") {
                    indent = r;
                }
                rep = t;
                if (t && typeof t !== "function" && (typeof t !== "object" || typeof t.length !== "number")) {
                    throw new Error("JSON.stringify");
                }
                return str("", {
                    "": e
                });
            };
            JSON.parse = function(text, reviver) {
                var j;
                function walk(e, t) {
                    var r;
                    var n;
                    var o = e[t];
                    if (o && typeof o === "object") {
                        for (r in o) {
                            if (Object.prototype.hasOwnProperty.call(o, r)) {
                                n = walk(o, r);
                                if (n !== undefined) {
                                    o[r] = n;
                                } else {
                                    delete o[r];
                                }
                            }
                        }
                    }
                    return reviver.call(e, t, o);
                }
                text = String(text);
                rx_dangerous.lastIndex = 0;
                if (rx_dangerous.test(text)) {
                    text = text.replace(rx_dangerous, function(e) {
                        return "\\u" + ("0000" + e.charCodeAt(0).toString(16)).slice(-4);
                    });
                }
                if (rx_one.test(text.replace(rx_two, "@").replace(rx_three, "]").replace(rx_four, ""))) {
                    j = eval("(" + text + ")");
                    return typeof reviver === "function" ? walk({
                        "": j
                    }, "") : j;
                }
                throw new SyntaxError("JSON.parse");
            };
            module.exports = JSON;
        },
        5521: function(e, t) {
            var o = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";
            t.nanoid = function e(t) {
                if (t === void 0) {
                    t = 21;
                }
                var r = "";
                var n = t;
                while (n--) {
                    r += o[Math.random() * 64 | 0];
                }
                return r;
            };
        },
        9185: function(e) {
            var o = 0;
            var i = 1;
            var a = 2;
            function u(e) {
                this._state = o;
                this._value = undefined;
                var t = this;
                function r(e) {
                    if (t._state !== o) return;
                    if (e instanceof u) {
                        e.then(r, n);
                    } else {
                        t._state = i;
                        t._value = e;
                    }
                }
                function n(e) {
                    if (t._state !== o) return;
                    t._state = a;
                    t._value = e;
                }
                try {
                    e(r, n);
                } catch (e) {
                    n(e);
                }
                if (this._state === o) {
                    throw new Error("Promise was not resolved synchronously");
                }
            }
            u.resolve = function(t) {
                return new u(function(e) {
                    e(t);
                });
            };
            u.reject = function(r) {
                return new u(function(e, t) {
                    t(r);
                });
            };
            u.all = function(a) {
                return new u(function(r, e) {
                    var n = [];
                    var o = a.length;
                    if (o === 0) {
                        r(n);
                        return;
                    }
                    function t(t) {
                        u.resolve(a[t]).then(function(e) {
                            n[t] = e;
                            o--;
                            if (o === 0) {
                                r(n);
                            }
                        }, e);
                    }
                    for (var i = 0; i < a.length; i++) {
                        t(i);
                    }
                });
            };
            u.race = function() {
                throw new Error("Not implemented");
            };
            u.prototype.then = function(e, t) {
                if (this._state === o) {
                    throw new Error("Promise was not resolved synchronously");
                }
                if (this._state === a) {
                    if (t === undefined) {
                        return u.reject(this._value);
                    }
                    try {
                        return u.resolve(t(this._value));
                    } catch (e) {
                        return u.reject(e);
                    }
                }
                if (this._state === i) {
                    if (e === undefined) {
                        return u.resolve(this._value);
                    }
                    if (this._value instanceof u) {
                        return this._value.then(e, t);
                    } else {
                        try {
                            return u.resolve(e(this._value));
                        } catch (e) {
                            return u.reject(e);
                        }
                    }
                }
            };
            u.prototype.catch = function(e) {
                return this.then(null, e);
            };
            e.exports = u;
        },
        9091: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.registerPlugin = t.loadPlugin = void 0;
            var o = $;
            function r(e, t) {
                var r = o[t];
                if (r != null) {
                    try {
                        r.destroy();
                    } catch (e) {
                        $.writeln("Failed to unload existing instance of " + t);
                    }
                }
                delete o[t];
                var n = new File(e);
                $.evalFile(n);
            }
            t.loadPlugin = r;
            function n(e, t) {
                if (o[e] != null) return;
                var r = t();
                o[e] = r;
            }
            t.registerPlugin = n;
        },
        8537: function(e, t, r) {
            "use strict";
            var n = r(8708);
            var o = this && this.__assign || function() {
                o = Object.assign || function(e) {
                    for (var t, r = 1, n = arguments.length; r < n; r++) {
                        t = arguments[r];
                        for (var o in t) if (Object.prototype.hasOwnProperty.call(t, o)) e[o] = t[o];
                    }
                    return e;
                };
                return o.apply(this, arguments);
            };
            t.__esModule = true;
            t.dispatchDiagnosticEvent = t.executeEventHandler = t.wrapApiImplementation = t.executeApiCall = void 0;
            var i = r(9008);
            function a(e) {
                try {
                    var t = e();
                    return n.stringify({
                        result: t
                    });
                } catch (e) {
                    return n.stringify({
                        error: l(e)
                    });
                }
            }
            t.executeApiCall = a;
            function u(n) {
                var t = {};
                var e = function(e) {
                    var r = n[e];
                    if (typeof r === "function") {
                        t[e] = function() {
                            var e = [];
                            for (var t = 0; t < arguments.length; t++) {
                                e[t] = arguments[t];
                            }
                            return a(function() {
                                return r.apply(n, e);
                            });
                        };
                    }
                };
                for (var r in n) {
                    e(r);
                }
                return t;
            }
            t.wrapApiImplementation = u;
            function s(e) {
                try {
                    e();
                } catch (e) {
                    v(e);
                }
            }
            t.executeEventHandler = s;
            function l(e) {
                if (e instanceof i.RetryableError) {
                    return o({
                        type: e.name,
                        retryOptions: e.retryParams
                    }, d(e));
                } else if (e instanceof i.UserError) {
                    return o({
                        type: e.name
                    }, d(e));
                } else if (e instanceof i.BaseError) {
                    return o({
                        type: e.name
                    }, d(e));
                } else if (e instanceof Error) {
                    return {
                        type: "UnhandledException",
                        message: e.description,
                        internalInfo: p(e)
                    };
                } else {
                    return {
                        type: "UnhandledException",
                        message: "Unknown error: ".concat(e)
                    };
                }
            }
            var c = 300;
            function p(e) {
                return {
                    jsxName: e.name,
                    jsxNumber: e.number,
                    jsxFileName: e.fileName,
                    jsxLine: e.line,
                    jsxSourceLine: f(e.source, e.line),
                    jsxStack: $.stack
                };
            }
            function f(e, t) {
                if (e == null || t == null) return null;
                var r = e.split("\n")[t - 1];
                if (r == null) return null;
                return r.length > c ? r.substr(0, c) + "..." : r;
            }
            function d(e) {
                return {
                    message: e.message,
                    internalInfo: o({
                        jsxName: e.name,
                        jsxStack: e.stack
                    }, e.getExtraData())
                };
            }
            function h(e, t) {
                if (t === void 0) {
                    t = {};
                }
                try {
                    var r = new CSXSEvent();
                    r.type = "com.studio.sc.api.Diagnostic";
                    r.data = n.stringify({
                        message: e,
                        data: t
                    });
                    r.dispatch();
                } catch (e) {}
            }
            t.dispatchDiagnosticEvent = h;
            function v(e) {
                var t = new CSXSEvent();
                t.type = "com.studio.sc.api.Error";
                t.data = n.stringify({
                    error: l(e)
                });
                t.dispatch();
            }
        },
        8459: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.drain = void 0;
            function r(e) {
                var t = e.splice(0);
                return t != null ? t : [];
            }
            t.drain = r;
        },
        9008: function(e, t, r) {
            "use strict";
            var n = r(8708);
            var i = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            var o = this && this.__assign || function() {
                o = Object.assign || function(e) {
                    for (var t, r = 1, n = arguments.length; r < n; r++) {
                        t = arguments[r];
                        for (var o in t) if (Object.prototype.hasOwnProperty.call(t, o)) e[o] = t[o];
                    }
                    return e;
                };
                return o.apply(this, arguments);
            };
            t.__esModule = true;
            t.RetryableError = t.UserError = t.StaleTargetError = t.Exception = t.BaseError = void 0;
            var a = function() {
                function e(e, t, r) {
                    this.name = e;
                    this.message = t;
                    this.stack = $.stack;
                    this.extraData = r;
                }
                e.prototype.serialize = function() {
                    return n.stringify(o({
                        name: this.name,
                        message: this.message,
                        jsxStack: this.stack
                    }, this.getExtraData()));
                };
                e.prototype.toString = function() {
                    return "".concat(this.name, ": ").concat(this.message);
                };
                e.prototype.getExtraData = function() {
                    var e;
                    return (e = this.extraData) !== null && e !== void 0 ? e : {};
                };
                return e;
            }();
            t.BaseError = a;
            var u = function(r) {
                i(e, r);
                function e(e, t) {
                    if (t === void 0) {
                        t = {};
                    }
                    return r.call(this, "UnhandledException", e, t) || this;
                }
                return e;
            }(a);
            t.Exception = u;
            var s = function(r) {
                i(e, r);
                function e(e, t) {
                    return r.call(this, "StaleTargetError", e, t) || this;
                }
                return e;
            }(a);
            t.StaleTargetError = s;
            var l = function(r) {
                i(e, r);
                function e(e, t) {
                    return r.call(this, "Error", e, t) || this;
                }
                return e;
            }(a);
            t.UserError = l;
            var c = function(o) {
                i(e, o);
                function e(e, t, r) {
                    var n = o.call(this, "RetryableError", e, r) || this;
                    n.retryParams = t;
                    return n;
                }
                return e;
            }(a);
            t.RetryableError = c;
        },
        5842: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.Plugin = void 0;
            var n = r(1008);
            var o = function() {
                function e() {
                    this.supportFiles = new n.SupportFiles();
                    this.initialized = false;
                }
                e.prototype.initPlugPlug = function() {
                    new ExternalObject("lib:PlugPlugExternalObject");
                };
                e.prototype.initPlugin = function() {};
                e.prototype.dispatchReadyEvent = function() {};
                e.prototype.initialize = function(e) {
                    if (this.initialized) return;
                    this.supportFiles.setExtensionPath(e);
                    this.initPlugPlug();
                    this.initPlugin();
                    this.dispatchReadyEvent();
                    this.initialized = true;
                };
                e.prototype.destroy = function() {};
                return e;
            }();
            t.Plugin = o;
        },
        1008: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.SupportFiles = void 0;
            var n = r(9008);
            var o = function() {
                function e() {
                    this.extensionPath = "";
                }
                e.prototype.setExtensionPath = function(e) {
                    this.extensionPath = e;
                };
                e.prototype.getFilePath = function(e) {
                    return this.getPlatformFilePath({
                        windows: e,
                        macos: e
                    });
                };
                e.prototype.getPlatformFilePath = function(e) {
                    if (this.extensionPath === "") throw new n.Exception("Extension path not set");
                    switch (File.fs) {
                      case "Windows":
                        return "".concat(this.extensionPath, "\\support_files\\").concat(e.windows);

                      case "Macintosh":
                        return "".concat(this.extensionPath, "/support_files/").concat(e.macos);

                      default:
                        throw new n.Exception("Unsupported platform: ".concat(File.fs));
                    }
                };
                return e;
            }();
            t.SupportFiles = o;
        },
        9401: function(e, t, r) {
            "use strict";
            var n = r(9185);
            t.__esModule = true;
            t.EditorManager = void 0;
            var i = r(6408);
            var o = r(6280);
            var a = r(6085);
            var u = r(4666);
            var s = r(2883);
            var l = r(3547);
            var c = r(633);
            var p = r(9008);
            var d = r(4259);
            var g = r(3290);
            var y = function() {
                function e(e, t, r, n, o) {
                    this.currentSelectionEditor = null;
                    this.activeUndoGroup = null;
                    this.undoGroupTimer = null;
                    this.editorGeneration = 0;
                    this.graphics = t;
                    this.events = new a.CEPEvents();
                    this.undoStack = r;
                    this.palettes = n;
                    this.presets = o;
                }
                e.prototype.updateSelectionEditor = function() {
                    var e;
                    var t = this.resolveEditedSequence();
                    if (t == null) return this.unbindSelectionEditor();
                    if ((e = this.currentSelectionEditor) === null || e === void 0 ? void 0 : e.isEqualToSelection(t.project, t.sequence)) {
                        return this.currentSelectionEditor.update();
                    }
                    try {
                        (0, u.activateProject)(t.project);
                    } catch (e) {
                        (0, s.reportDiagnostic)("Failed to activate the sequence owner for the selection editor", {
                            error: (0, s.describeError)(e)
                        });
                        return this.unbindSelectionEditor();
                    }
                    return this.createSelectionEditor(t.project, t.sequence);
                };
                e.prototype.getSerializedState = function() {
                    if (this.currentSelectionEditor == null) {
                        return null;
                    }
                    return this.currentSelectionEditor.serialize();
                };
                e.prototype.getPropertyValues = function() {
                    if (this.currentSelectionEditor == null) {
                        return null;
                    }
                    var e = this.currentSelectionEditor.getPropertyTree();
                    var t = {};
                    e.getPropertyValues(t);
                    return t;
                };
                e.prototype.setPropertyValue = function(e, t, r, o) {
                    var n = this;
                    var i = this.getProperty(e);
                    return this.getBoundHistory().executeTransaction(function() {
                        return i.setValue(t, r);
                    }).then(function() {
                        var e;
                        if (o) return;
                        return (e = n.currentSelectionEditor) === null || e === void 0 ? void 0 : e.update();
                    });
                };
                e.prototype.resetPropertyValue = function(e) {
                    var t = this;
                    var r = this.getProperty(e);
                    return this.getBoundHistory().executeTransaction(function() {
                        return r.resetValue();
                    }).then(function() {
                        var e;
                        return (e = t.currentSelectionEditor) === null || e === void 0 ? void 0 : e.update();
                    });
                };
                e.prototype.callPropertyAction = function(e, t, r) {
                    var n = this;
                    if (r === void 0) {
                        r = {};
                    }
                    var o = this.getProperty(e).callAction(t, r);
                    if ((t === "alignToPlayhead" || t === "apply") && o && typeof o.then === "function") {
                        return o.then(function(res) {
                            var s = n.currentSelectionEditor;
                            if (s && typeof s.update === "function") {
                                return s.update().then(function() { return res; });
                            }
                            return res;
                        });
                    }
                    return o;
                };
                e.prototype.saveUserPalette = function(e, t) {
                    var r = this;
                    var n = this.getProperty(e);
                    if (!(n instanceof o.PaletteProperty)) {
                        throw new p.Exception("Property is not a palette");
                    }
                    return n.savePalette(t).then(function() {
                        return r.rebuildSelectionEditor();
                    });
                };
                e.prototype.removeUserPalette = function(e) {
                    this.palettes.removeUserPalette(e);
                    return this.rebuildSelectionEditor();
                };
                e.prototype.startUndoGroup = function(e) {
                    var t, r, n;
                    var o = (r = (t = this.currentSelectionEditor) === null || t === void 0 ? void 0 : t.getProjectRef()) !== null && r !== void 0 ? r : null;
                    if (o == null) return;
                    if (((n = this.activeUndoGroup) === null || n === void 0 ? void 0 : n.matches(e, o)) && this.undoStack.holdsOpenValueGroup(o, this.activeUndoGroup.token)) {
                        this.restartUndoGroupTimer(e);
                        return;
                    }
                    if (this.activeUndoGroup != null) {
                        this.endUndoGroup();
                    }
                    var i = this.undoStack.openValueGroup(o);
                    this.activeUndoGroup = new P(e, o, i);
                    this.startUndoGroupTimer(e);
                };
                e.prototype.touchUndoGroup = function(e) {
                    if (this.activeUndoGroup == null || this.activeUndoGroup.undoGroupId !== e) return;
                    this.restartUndoGroupTimer(e);
                };
                e.prototype.restartUndoGroupTimer = function(e) {
                    var t;
                    (t = this.undoGroupTimer) === null || t === void 0 ? void 0 : t.cancel();
                    this.startUndoGroupTimer(e);
                };
                e.prototype.endUndoGroup = function(e) {
                    var t;
                    if (this.activeUndoGroup == null) return;
                    if (e != null && this.activeUndoGroup.undoGroupId !== e) {
                        throw new p.Exception("The undo group ID does not match the current undo group");
                    }
                    (t = this.undoGroupTimer) === null || t === void 0 ? void 0 : t.cancel();
                    this.undoGroupTimer = null;
                    var r = this.activeUndoGroup;
                    this.activeUndoGroup = null;
                    this.undoStack.closeValueGroup(r.project, r.token);
                };
                e.prototype.undo = function(e) {
                    if (e === void 0) {
                        e = false;
                    }
                    this.endUndoGroup();
                    return this.undoStack.undo(this.pressTarget(e), e);
                };
                e.prototype.redo = function(e) {
                    if (e === void 0) {
                        e = false;
                    }
                    this.endUndoGroup();
                    return this.undoStack.redo(this.pressTarget(e), e);
                };
                e.prototype.pressTarget = function(e) {
                    if (e) {
                        var t = app.project;
                        if (t != null) return (0, u.projectRef)(t);
                    }
                    return this.resolveUndoTarget();
                };
                e.prototype.resolveUndoTarget = function() {
                    var e = this.resolveEditedSequence();
                    if (e != null) {
                        try {
                            (0, u.activateProject)(e.project);
                            return (0, u.projectRef)(e.project);
                        } catch (e) {
                            (0, s.reportDiagnostic)("Failed to activate the sequence owner for an undo press", {
                                error: (0, s.describeError)(e)
                            });
                        }
                    }
                    return this.getBoundProject();
                };
                e.prototype.getBoundHistory = function() {
                    if (this.currentSelectionEditor == null) {
                        throw new p.Exception("Editor not initialized");
                    }
                    return this.currentSelectionEditor.getHistory();
                };
                e.prototype.getBoundProject = function() {
                    var e;
                    var t = app.project;
                    return (0, g.resolveBoundProject)({
                        edited: (e = this.currentSelectionEditor) === null || e === void 0 ? void 0 : e.getProjectRef(),
                        active: t != null ? (0, u.projectRef)(t) : null
                    });
                };
                e.prototype.startUndoGroupTimer = function(e) {
                    var t = this;
                    var r = (0, c.createTimer)(function() {
                        l.globalLock.wait(function() {
                            if (t.undoGroupTimer !== r) return;
                            t.endUndoGroup(e);
                        });
                    }, m);
                    this.undoGroupTimer = r;
                };
                e.prototype.resolveEditedSequence = function() {
                    var e;
                    var t = (e = app.project) === null || e === void 0 ? void 0 : e.activeSequence;
                    var r = t != null ? (0, u.getSequenceProject)(t) : null;
                    if (t == null || r == null) return null;
                    return {
                        project: r,
                        sequence: t
                    };
                };
                e.prototype.unbindSelectionEditor = function() {
                    this.editorGeneration++;
                    this.currentSelectionEditor = null;
                    return n.resolve();
                };
                e.prototype.rebuildSelectionEditor = function() {
                    var e = this.resolveEditedSequence();
                    if (e == null) return this.unbindSelectionEditor();
                    try {
                        (0, u.activateProject)(e.project);
                    } catch (e) {
                        this.unbindSelectionEditor();
                        throw e;
                    }
                    return this.createSelectionEditor(e.project, e.sequence);
                };
                e.prototype.createSelectionEditor = function(e, t) {
                    var r = this;
                    var n = ++this.editorGeneration;
                    var o = new i.SequenceSelectionEditor(this.graphics, this.events, this.palettes, this.presets, new d.ProjectValueRecorder(this.undoStack, (0, 
                    u.projectRef)(e)));
                    return o.initialize(e, t).then(function() {
                        if (n !== r.editorGeneration) return;
                        r.currentSelectionEditor = o;
                        r.events.notifyEditorReplaced();
                    });
                };
                e.prototype.getProperty = function(e) {
                    if (this.currentSelectionEditor == null) {
                        throw new p.Exception("Editor not initialized");
                    }
                    var t = this.currentSelectionEditor.getPropertyTree();
                    var r = t.findPropertyById(e);
                    if (r == null) {
                        throw new p.StaleTargetError("Property not found", {
                            propertyId: e
                        });
                    }
                    return r;
                };
                return e;
            }();
            t.EditorManager = y;
            var m = 1e3;
            var P = function() {
                function e(e, t, r) {
                    this.undoGroupId = e;
                    this.project = t;
                    this.token = r;
                }
                e.prototype.matches = function(e, t) {
                    return this.undoGroupId === e && (0, u.isSameProject)(this.project, t);
                };
                return e;
            }();
        },
        3290: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.resolveBoundProject = void 0;
            var n = r(9008);
            function o(e) {
                var t;
                var r = (t = e.edited) !== null && t !== void 0 ? t : e.active;
                if (r == null) throw new n.UserError("No project is open");
                return r;
            }
            t.resolveBoundProject = o;
        },
        6258: function(e, t, r) {
            "use strict";
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.ChangeSet = t.ParamTargetNotFoundException = void 0;
            var o = r(4666);
            var i = r(4530);
            var a = r(3066);
            var u = r(9008);
            var s = r(2883);
            var l = function(r) {
                n(e, r);
                function e(e, t) {
                    if (t === void 0) {
                        t = {};
                    }
                    return r.call(this, e, t) || this;
                }
                return e;
            }(u.Exception);
            t.ParamTargetNotFoundException = l;
            var c = function() {
                function e(e, t, r, n) {
                    this.sequenceId = e;
                    this.clipId = t;
                    this.paramIndex = r;
                    this.command = n;
                }
                e.prototype.mergeCommand = function(e) {
                    if (this.command instanceof a.ChangePlainValue && e instanceof a.ChangePlainValue) {
                        this.command.merge(e);
                    } else if (this.command instanceof a.ChangeColorValue && e instanceof a.ChangeColorValue) {
                        this.command.merge(e);
                    } else if (this.command instanceof a.ChangeDurationValue && e instanceof a.ChangeDurationValue) {
                        this.command.merge(e);
                    } else if (this.command instanceof a.ChangeTextValue && e instanceof a.ChangeTextValue) {
                        this.command.merge(e);
                    } else {
                        throw new u.Exception("Cannot merge values of different types");
                    }
                };
                e.prototype.apply = function(e, t, r) {
                    var n = this.getCommandContext(e, t, r);
                    this.command.apply(n);
                };
                e.prototype.revert = function(e) {
                    var t = this.getCommandContext(e);
                    this.command.revert(t);
                };
                e.prototype.getCommandContext = function(e, t, r) {
                    var n = this.getSequence(e, t);
                    if (n == null) throw new l("Sequence not found in param change", this.targetInfo());
                    var o = this.getClip(n, r);
                    if (o == null) throw new l("Clip not found in param change", this.targetInfo());
                    var i = this.getParam(o);
                    if (i == null) throw new l("Param not found in param change", this.targetInfo());
                    return {
                        project: e,
                        sequence: n,
                        clip: o,
                        param: i
                    };
                };
                e.prototype.targetInfo = function() {
                    return {
                        sequenceId: this.sequenceId,
                        clipId: this.clipId,
                        paramIndex: this.paramIndex
                    };
                };
                e.prototype.getSequence = function(e, t) {
                    if ((t === null || t === void 0 ? void 0 : t.sequenceID) === this.sequenceId) {
                        return t;
                    }
                    return (0, i.getSequenceById)(e, this.sequenceId);
                };
                e.prototype.getClip = function(e, t) {
                    if ((t === null || t === void 0 ? void 0 : t.nodeId) === this.clipId) {
                        return t;
                    }
                    for (var r = 0; r < e.videoTracks.length; r++) {
                        var n = e.videoTracks[r];
                        for (var o = 0; o < n.clips.length; o++) {
                            var i = n.clips[o];
                            if (i.nodeId === this.clipId) return i;
                        }
                    }
                    return null;
                };
                e.prototype.getParam = function(e) {
                    var t = e.getMGTComponent();
                    if (t == null) return null;
                    return t.properties[this.paramIndex];
                };
                return e;
            }();
            var p = function() {
                function e(e) {
                    this.changedValues = {};
                    this.project = e;
                }
                e.prototype.addChange = function(e, t, r, n) {
                    var o = this.getKey(e, t, r);
                    var i = this.changedValues[o];
                    if (i == null) {
                        i = new c(e, t, r, n);
                        this.changedValues[o] = i;
                    } else {
                        i.mergeCommand(n);
                    }
                    return i;
                };
                e.prototype.applyChange = function(e, t, r) {
                    var n = this.getProject();
                    if (n == null) throw new u.Exception("Project not found in changeset");
                    e.apply(n, t, r);
                };
                e.prototype.applyAll = function() {
                    var r = this.getProject();
                    if (r == null) throw new u.Exception("Project not found in changeset");
                    var e = function(e) {
                        var t = n.changedValues[e];
                        n.replayChange(function() {
                            return t.apply(r);
                        }, t);
                    };
                    var n = this;
                    for (var t in this.changedValues) {
                        e(t);
                    }
                };
                e.prototype.revertAll = function() {
                    var r = this.getProject();
                    if (r == null) throw new u.Exception("Project not found in changeset");
                    var e = function(e) {
                        var t = n.changedValues[e];
                        n.replayChange(function() {
                            return t.revert(r);
                        }, t);
                    };
                    var n = this;
                    for (var t in this.changedValues) {
                        e(t);
                    }
                };
                e.prototype.replayChange = function(e, t) {
                    try {
                        e();
                    } catch (e) {
                        if (e instanceof l) {
                            (0, s.reportDiagnostic)("Skipped a param change during replay", {
                                error: (0, s.describeError)(e),
                                target: t.targetInfo()
                            });
                            return;
                        }
                        throw e;
                    }
                };
                e.prototype.getProject = function() {
                    return (0, o.getProjectByRef)(this.project);
                };
                e.prototype.getKey = function(e, t, r) {
                    return "".concat(e, ":").concat(t, ":").concat(r);
                };
                return e;
            }();
            t.ChangeSet = p;
        },
        8711: function(e, t, r) {
            "use strict";
            var b = this && this.__assign || function() {
                b = Object.assign || function(e) {
                    for (var t, r = 1, n = arguments.length; r < n; r++) {
                        t = arguments[r];
                        for (var o in t) if (Object.prototype.hasOwnProperty.call(t, o)) e[o] = t[o];
                    }
                    return e;
                };
                return b.apply(this, arguments);
            };
            t.__esModule = true;
            t.ClipTreeBuilder = void 0;
            var n = r(2037);
            var I = r(3285);
            var v = r(3575);
            var j = r(5802);
            var E = r(8852);
            var _ = r(2971);
            var c = r(6280);
            var w = r(5645);
            var V = r(4559);
            var F = r(5938);
            var d = r(9388);
            var o = function() {
                function e(e, t, r, n) {
                    this.graphics = e;
                    this.events = t;
                    this.palettes = r;
                    this.history = n;
                }
                e.prototype.isClipEditable = function(e) {
                    if (e.projectItem == null) return false;
                    var t = e.projectItem.getMediaPath();
                    if (!/\.aegraphic$/.test(t)) return false;
                    var r = e.getMGTComponent();
                    if (r == null) return false;
                    return true;
                };
                e.prototype.buildClipTree = function(P, C) {
                    var T = this;
                    var e;
                    var t = j.PropertyTreeNode.createRootNode();
                    if (!this.isClipEditable(P)) return t;
                    var r = P.projectItem.getMediaPath();
                    var n = P.getMGTComponent();
                    var x;
                    try {
                        x = this.graphics.getGraphicParams(r);
                    } catch (e) {
                        return t;
                    }
                    var I = (0, v.getMetaPropertyValue)(n);
                    var w = C.getSettings();
                    if (x.controls.length !== n.properties.length) {
                        return t;
                    }
                    var o = (0, V.buildControlTree)(x.controls);
                    var S = (e = I === null || I === void 0 ? void 0 : I.pIgnC) !== null && e !== void 0 ? e : [];
                    var k = function(e) {
                        var t, r;
                        var n = e.control, o = e.originalIndex, i = e.parent, a = e.children;
                        if (n.type == V.ControlType.Group) {
                            var u = j.PropertyTreeNode.createGroupNode(n.name);
                            for (var s = 0, l = a; s < l.length; s++) {
                                var c = l[s];
                                var p = k(c);
                                for (var f = 0, d = p; f < d.length; f++) {
                                    var h = d[f];
                                    u.addChild(h);
                                }
                            }
                            return [ u ];
                        } else if (n.type === V.ControlType.Slider && (0, V.isDurationControl)(n, i)) {
                            var v = b(b({}, M(w)), {
                                defaultDuration: (t = I === null || I === void 0 ? void 0 : I.defDur) !== null && t !== void 0 ? t : n["default"],
                                maxDuration: (r = I === null || I === void 0 ? void 0 : I.maxDur) !== null && r !== void 0 ? r : 0
                            });
                            var g = new E.DurationProperty(T.events, T.history, C, P, o, v);
                            return [ j.PropertyTreeNode.createPropertyNode(g) ];
                        } else if (n.type == V.ControlType.Text) {
                            return T.createTextNodes(n, I, P, C, o);
                        } else {
                            var y = (0, F.createValueDefinitionFromControl)(n, i === null || i === void 0 ? void 0 : i.control);
                            if (y == null) return [];
                            var m = n.type === V.ControlType.Media;
                            var v = {
                                valueType: q(n.type),
                                defaultValue: A(n),
                                includeInPreset: !(0, V.isControlIgnored)(e, S) && !m,
                                graphicWidth: x.width,
                                graphicHeight: x.height
                            };
                            var g = new _.MogrtProperty(T.events, n.name, T.history, C, P, o, y, v);
                            return [ j.PropertyTreeNode.createPropertyNode(g) ];
                        }
                    };
                    var i = j.PropertyTreeNode.createSectionNode("Precomp Settings");
                    for (var a = 0, u = o; a < u.length; a++) {
                        var s = u[a];
                        var l = s.control;
                        if (!(0, V.isCaptionGroup)(l) && !(0, V.isMetadataGroup)(l)) {
                            var p = k(s);
                            for (var f = 0, d = p; f < d.length; f++) {
                                var h = d[f];
                                i.addChild(h);
                            }
                        }
                    }
                    t.addChild(i);
                    this.combineCheckboxGroups(t);
                    this.combineColorGroups(t);
                    this.combineTextProperties(t);
                    this.addPaletteProperty(t, x, I);
                    return t;
                };
                e.prototype.createTextNodes = function(e, t, r, n, o) {
                    var i;
                    var a = {
                        history: this.history,
                        sequence: n,
                        clip: r,
                        paramIndex: o,
                        defaultValue: e["default"]
                    };
                    var u = (i = t === null || t === void 0 ? void 0 : t.fontReuseGroupId) !== null && i !== void 0 ? i : null;
                    var s;
                    var l = [];
                    if ((0, I.isFontFamilyEditable)(e["default"])) {
                        var c = new w.FontFamilyProperty(this.events, "Font", a, u);
                        l.push(c);
                        s = c.id;
                    }
                    if ((0, I.isFontSizeEditable)(e["default"])) {
                        var p = new w.FontSizeProperty(this.events, "Font Size", a);
                        l.push(p);
                    }
                    if ((0, I.isStyleEditable)(e["default"])) {
                        var f = new w.FontBoldProperty(this.events, "Bold", a);
                        l.push(f);
                        var d = new w.FontItalicProperty(this.events, "Italic", a);
                        l.push(d);
                        var h = new w.FontVariantProperty(this.events, "Variant", a);
                        l.push(h);
                    }
                    var v = new w.TextGroupProperty(this.events, e.name, l);
                    var g = j.PropertyTreeNode.createTextPropertiesGroupNode(e.name, v);
                    var y = new w.TextProperty(this.events, e.name, a, s);
                    var m = j.PropertyTreeNode.createPropertyNode(y);
                    g.addChild(m);
                    for (var P = 0, C = l; P < C.length; P++) {
                        var T = C[P];
                        var x = j.PropertyTreeNode.createPropertyNode(T);
                        g.addChild(x);
                    }
                    return [ g ];
                };
                e.prototype.combineCheckboxGroups = function(e) {
                    function v(e) {
                        var t;
                        var r = e.findChildrenByType(j.PropertyTreeNodeType.Group);
                        var n = e.findChildrenByType(j.PropertyTreeNodeType.Property);
                        for (var o = 0, i = r; o < i.length; o++) {
                            var a = i[o];
                            var u = null;
                            for (var s = 0, l = n; s < l.length; s++) {
                                var c = l[s];
                                var p = (t = c.property) === null || t === void 0 ? void 0 : t.getValueDefinition().getName();
                                if (p === "Checkbox" && c.name == a.name) {
                                    u = c;
                                    break;
                                }
                            }
                            if (!u) continue;
                            e.removeChild(u);
                            a.property = u.property;
                        }
                        for (var f = 0, d = e.children; f < d.length; f++) {
                            var h = d[f];
                            v(h);
                        }
                    }
                    v(e);
                };
                e.prototype.combineColorGroups = function(e) {
                    function u(e) {
                        for (var t = 0; t < e.children.length; t++) {
                            var r = e.children[t];
                            if (h(r)) {
                                var n = e.children[t + 1];
                                if (n == null) continue;
                                var o = "".concat(r.name, " Enabled");
                                var i = "".concat(r.name, " Opacity");
                                if (n.name === i || n.name === o) {
                                    var a = j.PropertyTreeNode.createColorGroupNode(r.name);
                                    e.children.splice(t, 2, a);
                                    a.addChild(r);
                                    a.addChild(n);
                                }
                            } else {
                                u(r);
                            }
                        }
                    }
                    u(e);
                };
                e.prototype.combineTextProperties = function(e) {
                    var l = [ "Auto Leading", "Leading", "Tracking", "Paragraph" ];
                    function c(e) {
                        var t = e.children.slice();
                        for (var r = 0, n = t; r < n.length; r++) {
                            var o = n[r];
                            if (o.property instanceof w.TextGroupProperty) {
                                for (var i = 0, a = l; i < a.length; i++) {
                                    var u = a[i];
                                    var s = e.findChildByName("Text Properties - ".concat(o.name, " - ").concat(u));
                                    if (s == null || s.property == null) continue;
                                    e.removeChild(s);
                                    o.addChild(s);
                                    o.property.addProperty(s.property);
                                    s.name = u;
                                }
                            } else {
                                c(o);
                            }
                        }
                    }
                    c(e);
                };
                e.prototype.addPaletteProperty = function(e, t, r) {
                    var n, o, i;
                    var a = (i = (n = r === null || r === void 0 ? void 0 : r.paletteGroupId) !== null && n !== void 0 ? n : ((o = t.meta) === null || o === void 0 ? void 0 : o.paletteGroupId)) !== null && i !== void 0 ? i : null;
                    if (a == null) return;
                    var u = c.PaletteProperty.create(this.events, this.palettes, e, a);
                    if (u == null) return;
                    var s = j.PropertyTreeNode.createPropertyNode(u);
                    function l(e) {
                        for (var t = 0; t < e.children.length; t++) {
                            var r = e.children[t];
                            if (h(r) || r.type === j.PropertyTreeNodeType.ColorGroup) {
                                e.insertChild(s, t);
                                return true;
                            }
                            if (r.children.length > 0) {
                                if (l(r)) return true;
                            }
                        }
                        return false;
                    }
                    l(e);
                };
                return e;
            }();
            t.ClipTreeBuilder = o;
            function h(e) {
                var t;
                return ((t = e.property) === null || t === void 0 ? void 0 : t.getValueDefinition().getName()) === "Color";
            }
            function q(e) {
                switch (e) {
                  case V.ControlType.Color:
                    return _.MogrtValueType.Color;

                  case V.ControlType.Point2D:
                  case V.ControlType.Point2DExt:
                    return _.MogrtValueType.Point2D;

                  case V.ControlType.Dropdown:
                    return _.MogrtValueType.Dropdown;

                  case V.ControlType.Media:
                    return _.MogrtValueType.Media;

                  default:
                    return _.MogrtValueType.Default;
                }
            }
            function A(e) {
                switch (e.type) {
                  case V.ControlType.Checkbox:
                  case V.ControlType.Slider:
                  case V.ControlType.Angle:
                  case V.ControlType.Dropdown:
                    return e["default"];

                  case V.ControlType.Point2D:
                  case V.ControlType.Point2DExt:
                    return [ e["default"].x, e["default"].y ];

                  case V.ControlType.Color:
                    return (0, n.hexStringToColor)(e["default"]);
                }
            }
            function M(e) {
                var t;
                var r = e.videoFrameRate.seconds;
                var n = r > 0 ? (1 / r) : 30;
                var o = false;
                if (e.videoDisplayFormat in i) {
                    t = i[e.videoDisplayFormat], n = t[0], o = t[1];
                }
                return {
                    frameDuration: r,
                    displayFrameRate: n,
                    dropFrame: o
                };
            }
            var i = {
                100: [ 24, false ],
                101: [ 25, false ],
                102: [ 29.97, true ],
                103: [ 29.97, false ],
                104: [ 30, false ],
                105: [ 50, false ],
                106: [ 59.94, true ],
                107: [ 59.94, false ],
                108: [ 60, false ],
                110: [ 23.976, false ],
                113: [ 48, false ]
            };
        },
        1186: function(e, t, r) {
            "use strict";
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.Clip = void 0;
            var o = r(4339);
            var i = function(r) {
                n(e, r);
                function e(e) {
                    var t = r.call(this) || this;
                    t.clip = e;
                    return t;
                }
                e.prototype.getName = function() {
                    return this.clip.name;
                };
                e.prototype.getSourceIdentifier = function() {
                    var e = this.clip.projectItem.getMediaPath();
                    return a(e);
                };
                return e;
            }(o.CompositionItem);
            t.Clip = i;
            function a(e) {
                var t = u.exec(e);
                if (!t) return "";
                return t[1];
            }
            var u = /([^\/\\]+?)(?: \d+x\d+)?\.aegraphic$/;
        },
        2171: function(e, t, r) {
            "use strict";
            var n = r(9185);
            t.__esModule = true;
            t.ColorEditor = void 0;
            var i = r(1598);
            var a = r(5802);
            var o = function() {
                function e(e, t, r, n, o) {
                    this.currentProperties = i.emptyColorProperties;
                    this.events = e;
                    this.history = t;
                    this.sequence = r;
                    this.clips = n;
                    this.propertyTree = o;
                }
                e.prototype.initialize = function() {
                    return this.updateColorsSection().then(function() {});
                };
                e.prototype.update = function() {
                    var t = this;
                    return this.updateColorsSection().then(function(e) {
                        if (e) {
                            t.events.notifyPropertyTreeChanged();
                        }
                    });
                };
                e.prototype.updateColorsSection = function() {
                    var e = i.SelectionColorProperty.createForClips(this.events, this.history, this.sequence, this.clips);
                    if (u(this.currentProperties, e)) {
                        return n.resolve(false);
                    }
                    this.removeColorsSection();
                    this.currentProperties = e;
                    var t = this.addColorsSection(e.instances);
                    return t.initializePropertyValues().then(function() {
                        return true;
                    });
                };
                e.prototype.removeColorsSection = function() {
                    var e = this.propertyTree.findChildByName("Colors");
                    if (e) this.propertyTree.removeChild(e);
                };
                e.prototype.addColorsSection = function(e) {
                    var t = a.PropertyTreeNode.createSectionNode("Colors");
                    this.propertyTree.addChild(t);
                    for (var r = 0, n = e; r < n.length; r++) {
                        var o = n[r];
                        t.addChild(a.PropertyTreeNode.createPropertyNode(o));
                    }
                    return t;
                };
                return e;
            }();
            t.ColorEditor = o;
            function u(e, t) {
                if (e.size !== t.size) return false;
                for (var r in e.colors) {
                    if (!(r in t.colors)) return false;
                }
                return true;
            }
        },
        3066: function(e, t, r) {
            "use strict";
            var n = this && this.__assign || function() {
                n = Object.assign || function(e) {
                    for (var t, r = 1, n = arguments.length; r < n; r++) {
                        t = arguments[r];
                        for (var o in t) if (Object.prototype.hasOwnProperty.call(t, o)) e[o] = t[o];
                    }
                    return e;
                };
                return n.apply(this, arguments);
            };
            t.__esModule = true;
            t.ChangeTextValue = t.ChangeDurationValue = t.ChangeColorValue = t.ChangePlainValue = void 0;
            var o = r(2037);
            var i = r(8736);
            var a = r(3285);
            var u = r(7811);
            function s(e, t) {
                if (typeof e === "number" && typeof t === "number") return (0, i.isNumberClose)(e, t);
                if (e instanceof Array && t instanceof Array) {
                    if (e.length !== t.length) return false;
                    for (var r = 0; r < e.length; r++) {
                        if (!s(e[r], t[r])) return false;
                    }
                    return true;
                }
                return e === t;
            }
            var l = function() {
                function e(e, t) {
                    this.previousValue = e;
                    this.nextValue = t;
                }
                e.prototype.apply = function(e) {
                    e.param.setValue(this.nextValue, true);
                };
                e.prototype.revert = function(e) {
                    e.param.setValue(this.previousValue, true);
                };
                e.prototype.isNoOp = function() {
                    return s(this.previousValue, this.nextValue);
                };
                e.prototype.merge = function(e) {
                    this.nextValue = e.nextValue;
                };
                return e;
            }();
            t.ChangePlainValue = l;
            var c = function() {
                function e(e, t) {
                    this.previousValue = e;
                    this.nextValue = t;
                }
                e.prototype.apply = function(e) {
                    this.setValue(e.param, this.nextValue);
                };
                e.prototype.revert = function(e) {
                    this.setValue(e.param, this.previousValue);
                };
                e.prototype.isNoOp = function() {
                    return (0, o.isColorValueEqual)(this.previousValue, this.nextValue);
                };
                e.prototype.merge = function(e) {
                    this.nextValue = e.nextValue;
                };
                e.prototype.setValue = function(e, t) {
                    (0, u.setPropertyColorValue)(e, t);
                };
                return e;
            }();
            t.ChangeColorValue = c;
            var p = function() {
                function e(e, t, r) {
                    this.maxDuration = e;
                    this.previousValue = t;
                    this.nextValue = r;
                }
                e.prototype.apply = function(e) {
                    if (this.previousParamValue === undefined) {
                        try { this.previousParamValue = e.param.getValue(); } catch (_ePrev) {}
                    }
                    this.resizeClip(e.clip, e.param, this.nextValue);
                };
                e.prototype.revert = function(e) {
                    if (this.previousParamValue !== undefined) {
                        e.param.setValue(this.previousParamValue, true);
                        var a = new Time();
                        a.seconds = e.clip.start.seconds + this.previousValue;
                        e.clip.end = a;
                    } else {
                        this.resizeClip(e.clip, e.param, this.previousValue);
                    }
                };
                e.prototype.isNoOp = function() {
                    return (0, i.isNumberClose)(this.previousValue, this.nextValue);
                };
                e.prototype.merge = function(e) {
                    this.nextValue = e.nextValue;
                };
                e.prototype.resizeClip = function(e, t, r) {
                    var n = e.inPoint.seconds;
                    var o = this.maxDuration > 0 ? Math.max(0, this.maxDuration - e.outPoint.seconds) : 0;
                    var i = r + n + o;
                    t.setValue(i, true);
                    var a = new Time();
                    a.seconds = e.start.seconds + r;
                    e.end = a;
                };
                return e;
            }();
            t.ChangeDurationValue = p;
            var f = function() {
                function e(e, t) {
                    this.previousValue = e;
                    this.nextValue = t;
                }
                e.prototype.apply = function(e) {
                    this.setValue(e.param, this.nextValue);
                };
                e.prototype.revert = function(e) {
                    this.setValue(e.param, this.previousValue);
                };
                e.prototype.isNoOp = function(e) {
                    if (e == null) return false;
                    try {
                        var t = (0, a.parseTextValue)(e.getValue());
                        return (0, a.serializeTextValue)(this.compose(t, this.nextValue)) === (0, 
                        a.serializeTextValue)(t);
                    } catch (e) {
                        return false;
                    }
                };
                e.prototype.merge = function(e) {
                    this.previousValue = n(n({}, e.previousValue), this.previousValue);
                    this.nextValue = n(n({}, this.nextValue), e.nextValue);
                };
                e.prototype.setValue = function(e, t) {
                    e.setValue((0, a.serializeTextValue)(this.compose((0, a.parseTextValue)(e.getValue()), t)), true);
                };
                e.prototype.compose = function(e, t) {
                    if (t.textContent != null) e = (0, a.setEditText)(e, t.textContent);
                    if (t.fontName != null) e = (0, a.setFontFamily)(e, t.fontName);
                    if (t.fontSize != null) e = (0, a.setFontSize)(e, t.fontSize);
                    if (t.fontBold != null) e = (0, a.setFontFauxBold)(e, t.fontBold);
                    if (t.fontItalic != null) e = (0, a.setFontFauxItalic)(e, t.fontItalic);
                    if (t.fontVariant != null) e = (0, a.setFontFauxVariant)(e, t.fontVariant);
                    return e;
                };
                return e;
            }();
            t.ChangeTextValue = f;
        },
        6085: function(e, t, r) {
            "use strict";
            var n = r(8708);
            var o = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.CEPEvents = void 0;
            var i = r(9932);
            var a = function(e) {
                o(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.notifyEditorReplaced = function() {
                    var e = new CSXSEvent();
                    e.type = "com.studio.sc.Editor.CurrentInstanceReplaced";
                    e.dispatch();
                };
                t.prototype.notifyPropertyTreeChanged = function() {
                    var e = new CSXSEvent();
                    e.type = "com.studio.sc.Editor.PropertyTreeChanged";
                    e.dispatch();
                };
                t.prototype.notifyPropertyValueChanged = function(e, t) {
                    var r = new CSXSEvent();
                    r.type = "com.studio.sc.Editor.PropertyValueChanged";
                    r.data = n.stringify({
                        id: e,
                        value: t
                    });
                    r.dispatch();
                };
                t.prototype.notifyCorruptedClipsDetected = function() {
                    var e = new CSXSEvent();
                    e.type = "com.studio.sc.Editor.CorruptedClipsDetected";
                    e.dispatch();
                };
                t.prototype.notifySequenceActivated = function() {
                    var e = new CSXSEvent();
                    e.type = "com.studio.sc.Editor.SequenceActivated";
                    e.dispatch();
                };
                return t;
            }(i.Events);
            t.CEPEvents = a;
        },
        8852: function(e, t, r) {
            "use strict";
            var n = r(9185);
            var o = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.DurationProperty = void 0;
            var i = r(9008);
            var a = r(7638);
            var s = r(3066);
            var l = r(5938);
            var c = r(4425);
            var p = r(1413);
            var f = r(8736);
            var u = function(u) {
                o(e, u);
                function e(e, t, r, n, o, i) {
                    var a = u.call(this, e, "Duration") || this;
                    a.history = t;
                    a.sequence = r;
                    a.clip = n;
                    a.paramIndex = o;
                    a.spec = i;
                    a.registerAction("alignToPlayhead", a.alignToPlayhead);
                    return a;
                }
                e.prototype.shouldIncludeInPreset = function() {
                    return false;
                };
                e.prototype.isResetSupported = function() {
                    return true;
                };
                e.prototype.getValueDefinition = function() {
                    return new l.TimeValueDefinition(1 / this.spec.displayFrameRate, this.spec.dropFrame, 0, this.spec.maxDuration);
                };
                e.prototype.fetchValueFromSource = function() {
                    return n.resolve(this.clip.duration.seconds);
                };
                e.prototype.updateValueInSource = function(e, t) {
                    if (typeof e !== "number") return n.resolve();
                    if (t) {
                        e += this.clip.duration.seconds;
                    }
                    this.resizeClip(e);
                    return n.resolve();
                };
                e.prototype.resetValueInSource = function() {
                    this.resizeClip(this.spec.defaultDuration);
                    return n.resolve();
                };
                e.prototype.alignToPlayhead = function() {
                    var e = this;
                    var t = this.sequence.getPlayerPosition();
                    if (t.seconds <= this.clip.start.seconds) return n.resolve({ aligned: false });
                    var r = t.seconds - this.clip.start.seconds;
                    return this.history.executeTransaction(function() {
                        e.resizeClip(r);
                        return n.resolve({ aligned: true });
                    });
                };
                e.prototype.resizeClip = function(e) {
                    var minFrame = (this.spec.frameDuration && this.spec.frameDuration > 0) ? this.spec.frameDuration : (1 / 30);
                    if (e < minFrame) {
                        e = minFrame;
                    }
                    if (this.spec.maxDuration > 0 && e > this.spec.maxDuration) {
                        e = this.spec.maxDuration;
                    }
                    var t = this.getDurationLimit();
                    if (t >= 0 && e > t) {
                        e = t;
                    }
                    var r = this.clip.duration.seconds;
                    if ((0, f.isNumberClose)(e, r)) return;
                    var n = new s.ChangeDurationValue(this.spec.maxDuration, r, e);
                    this.history.recordChange(this.sequence, this.clip, this.paramIndex, n);
                };
                e.prototype.getDurationLimit = function() {
                    var e = this.getClipLocation();
                    var t = this.sequence.videoTracks[e.trackIndex];
                    if (t.clips.numItems === e.clipIndex + 1) {
                        return -1;
                    }
                    return t.clips[e.clipIndex + 1].start.seconds - this.clip.start.seconds;
                };
                e.prototype.getClipLocation = function() {
                    var e;
                    if (this.clipLocation != null) {
                        try {
                            var t = (0, p.getClip)(this.sequence, this.clipLocation);
                            if (t !== this.clip && (!t || !this.clip || !t.nodeId || String(t.nodeId) !== String(this.clip.nodeId))) {
                                this.clipLocation = undefined;
                            }
                        } catch (e) {
                            this.clipLocation = undefined;
                        }
                    }
                    (e = this.clipLocation) !== null && e !== void 0 ? e : this.clipLocation = (0, 
                    p.getClipLocation)(this.clip, this.sequence);
                    if (this.clipLocation.type !== c.ClipType.Video) {
                        throw new i.Exception("Invalid clip type for duration property");
                    }
                    return this.clipLocation;
                };
                return e;
            }(a.Property);
            t.DurationProperty = u;
        },
        2971: function(e, t, r) {
            "use strict";
            var o = r(9185);
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.MogrtValueType = t.MogrtProperty = void 0;
            var u = r(9008);
            var i = r(7638);
            var a = r(7811);
            var s = r(3066);
            var l = function(l) {
                n(e, l);
                function e(e, t, r, n, o, i, a, u) {
                    var s = l.call(this, e, t) || this;
                    s.history = r;
                    s.sequence = n;
                    s.clip = o;
                    s.paramIndex = i;
                    s.definition = a;
                    s.spec = u;
                    return s;
                }
                e.prototype.isResetSupported = function() {
                    return this.spec.defaultValue != null;
                };
                e.prototype.shouldIncludeInPreset = function() {
                    return this.spec.includeInPreset;
                };
                e.prototype.fetchValueFromSource = function() {
                    if (this.spec.valueType == c.Color) {
                        return this.getColorValue();
                    } else if (this.spec.valueType == c.Point2D) {
                        return this.getPoint2DValue();
                    } else if (this.spec.valueType == c.Dropdown) {
                        return this.getDropdownValue();
                    } else if (this.spec.valueType == c.Media) {
                        return this.getMediaValue();
                    } else {
                        return this.getPlainValue();
                    }
                };
                e.prototype.updateValueInSource = function(e, t) {
                    if (!this.definition.isValueValid(e)) {
                        return o.reject(new Error("Invalid value"));
                    }
                    if (this.spec.valueType == c.Color) {
                        return this.setColorValue(e, t);
                    } else if (this.spec.valueType == c.Point2D) {
                        return this.setPoint2DValue(e, t);
                    } else if (this.spec.valueType == c.Dropdown) {
                        return this.setDropdownValue(e, t);
                    } else {
                        return this.setPlainValue(e, t);
                    }
                };
                e.prototype.resetValueInSource = function() {
                    var e = this.spec.defaultValue;
                    if (e == null) return o.resolve();
                    if (this.spec.valueType == c.Color) {
                        return this.setColorValue(e, false);
                    } else if (this.spec.valueType == c.Point2D) {
                        return this.setPoint2DValue(e, false);
                    } else {
                        return this.setPlainValue(e, false);
                    }
                };
                e.prototype.getPlainValue = function() {
                    var e = this.getParam().getValue();
                    return o.resolve(e);
                };
                e.prototype.setPlainValue = function(r, e) {
                    var n = this;
                    if (e) {
                        r += this.getParam().getValue();
                    }
                    return this.getPlainValue().then(function(e) {
                        var t = new s.ChangePlainValue(e, r);
                        n.recordValueChange(t);
                    });
                };
                e.prototype.getColorValue = function() {
                    var e = (0, a.getPropertyColorValue)(this.getParam());
                    if (e == null) return o.reject(new Error("Invalid color value"));
                    return o.resolve(e);
                };
                e.prototype.setColorValue = function(n, o) {
                    var i = this;
                    return this.getColorValue().then(function(e) {
                        var t = p(e, n, o);
                        var r = new s.ChangeColorValue(e, t);
                        i.recordValueChange(r);
                    });
                };
                e.prototype.getPoint2DValue = function() {
                    var e = this.getParam().getValue(), t = e[0], r = e[1];
                    var n = [ t * this.spec.graphicWidth, r * this.spec.graphicHeight ];
                    return o.resolve(n);
                };
                e.prototype.setPoint2DValue = function(n, o) {
                    var i = this;
                    return this.getPoint2DValue().then(function(e) {
                        var t = p(e, n, o);
                        var r = new s.ChangePlainValue(i.convertPointToParamValue(e), i.convertPointToParamValue(t));
                        i.recordValueChange(r);
                    });
                };
                e.prototype.getDropdownValue = function() {
                    var e = this.getParam().getValue() + 1;
                    return o.resolve(e);
                };
                e.prototype.setDropdownValue = function(r, e) {
                    var n = this;
                    if (e) {
                        return o.reject(new Error("Relative value is not supported for dropdown property"));
                    }
                    return this.getDropdownValue().then(function(e) {
                        var t = new s.ChangePlainValue(e - 1, r - 1);
                        n.recordValueChange(t);
                    });
                };
                e.prototype.getMediaValue = function() {
                    return o.resolve({
                        id: 0,
                        name: ""
                    });
                };
                e.prototype.getValueDefinition = function() {
                    return this.definition;
                };
                e.prototype.getParam = function() {
                    return this.clip.getMGTComponent().properties[this.paramIndex];
                };
                e.prototype.recordValueChange = function(e) {
                    this.history.recordChange(this.sequence, this.clip, this.paramIndex, e);
                };
                e.prototype.convertPointToParamValue = function(e) {
                    var t = e[0], r = e[1];
                    return [ t / this.spec.graphicWidth, r / this.spec.graphicHeight ];
                };
                return e;
            }(i.Property);
            t.MogrtProperty = l;
            var c;
            (function(e) {
                e[e["Default"] = 0] = "Default";
                e[e["Color"] = 1] = "Color";
                e[e["Point2D"] = 2] = "Point2D";
                e[e["Dropdown"] = 3] = "Dropdown";
                e[e["Media"] = 4] = "Media";
            })(c || (t.MogrtValueType = c = {}));
            function p(e, t, r) {
                if (e.length !== t.length) {
                    throw new u.Exception("Array sizes do not match");
                }
                var n = e.slice();
                for (var o = 0; o < t.length; o++) {
                    var i = e[o];
                    var a = t[o];
                    if (a == null) continue;
                    if (r) {
                        n[o] = i + a;
                    } else {
                        n[o] = a;
                    }
                }
                return n;
            }
        },
        1598: function(e, t, r) {
            "use strict";
            var n = r(9185);
            var o = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.SelectionColorProperty = t.emptyColorProperties = void 0;
            var i = r(7638);
            var p = r(2037);
            var f = r(7811);
            var d = r(3066);
            var u = r(5938);
            t.emptyColorProperties = {
                size: 0,
                colors: {},
                instances: []
            };
            var a = function(a) {
                o(l, a);
                function l(e, t, r, n, o) {
                    var i = a.call(this, e, (0, p.colorToHexString)(t)) || this;
                    i.color = t;
                    i.history = r;
                    i.sequence = n;
                    i.clips = o;
                    i.valueDefinition = new u.ColorValueDefinition();
                    return i;
                }
                l.createForClips = function(e, t, r, n) {
                    var o = c(n);
                    var i = [];
                    var a = 0;
                    for (var u in o) {
                        var s = o[u];
                        i.push(new l(e, s, t, r, n));
                        a++;
                    }
                    return {
                        size: a,
                        colors: o,
                        instances: i
                    };
                };
                l.prototype.shouldIncludeInPreset = function() {
                    return false;
                };
                l.prototype.fetchValueFromSource = function() {
                    return n.resolve(this.color);
                };
                l.prototype.getValueDefinition = function() {
                    return this.valueDefinition;
                };
                l.prototype.updateValueInSource = function(e, t) {
                    if (t) return n.reject(new Error("Relative updates not supported"));
                    if (!this.valueDefinition.isValueValid(e)) {
                        return n.reject(new Error("Invalid value"));
                    }
                    var r = e;
                    this.updateColor(this.clips, this.color, r);
                    return n.resolve();
                };
                l.prototype.wantsRevealEditTab = function() {
                    return false;
                };
                l.prototype.updateColor = function(e, t, r) {
                    for (var n = 0, o = e; n < o.length; n++) {
                        var i = o[n];
                        var a = i.getMGTComponent();
                        if (!a) continue;
                        for (var u = 0; u < a.properties.length; u++) {
                            var s = a.properties[u];
                            var l = void 0;
                            try {
                                l = (0, f.getPropertyColorValue)(s);
                            } catch (e) {
                                continue;
                            }
                            if (l == null || !(0, p.isColorValueEqual)(l, t)) continue;
                            var c = new d.ChangeColorValue(l, r);
                            this.history.recordChange(this.sequence, i, u, c);
                        }
                    }
                };
                return l;
            }(i.Property);
            t.SelectionColorProperty = a;
            function c(e) {
                var t = {};
                for (var r = 0, n = e; r < n.length; r++) {
                    var o = n[r];
                    var i = o.getMGTComponent();
                    if (!i) continue;
                    for (var a = 0; a < i.properties.length; a++) {
                        var u = i.properties[a];
                        var s = void 0;
                        try {
                            s = (0, f.getPropertyColorValue)(u);
                        } catch (e) {
                            continue;
                        }
                        if (s == null) continue;
                        var l = (0, p.colorToHexString)(s);
                        t[l] = s;
                    }
                }
                return t;
            }
        },
        5645: function(e, t, r) {
            "use strict";
            var i = r(9185);
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.FontVariantProperty = t.FontItalicProperty = t.FontBoldProperty = t.FontFamilyProperty = t.FontSizeProperty = t.TextValueDefinition = t.TextProperty = t.TextGroupProperty = void 0;
            var a = r(9008);
            var o = r(7638);
            var u = r(3285);
            var s = r(3066);
            var l = r(5938);
            var c = r(9388);
            var p = function(o) {
                n(e, o);
                function e(e, t, r) {
                    var n = o.call(this, e, t) || this;
                    n.properties = r;
                    return n;
                }
                e.prototype.getValueDefinition = function() {
                    return new l.NoValueDefinition();
                };
                e.prototype.isResetSupported = function() {
                    return true;
                };
                e.prototype.shouldIncludeInPreset = function() {
                    return false;
                };
                e.prototype.fetchValueFromSource = function() {
                    return i.resolve(undefined);
                };
                e.prototype.updateValueInSource = function(e, t) {
                    return i.resolve();
                };
                e.prototype.resetValueInSource = function() {
                    var e = (0, c.map)(this.properties, function(e) {
                        return e.resetValueInSource();
                    });
                    return i.all(e).then(function() {});
                };
                e.prototype.addProperty = function(e) {
                    this.properties.push(e);
                };
                return e;
            }(o.Property);
            t.TextGroupProperty = p;
            var f = function(o) {
                n(e, o);
                function e(e, t, r) {
                    var n = o.call(this, e, t) || this;
                    n.options = r;
                    return n;
                }
                e.prototype.fetchValueFromSource = function() {
                    var e = this.getParam().getValue();
                    var t = (0, u.parseTextValue)(e);
                    var r = this.getValueFromText(t);
                    return i.resolve(r);
                };
                e.prototype.updateValueInSource = function(e, t) {
                    var r = this.getParam().getValue();
                    var n = (0, u.parseTextValue)(r);
                    var o = this.setValueToText(n, e, t);
                    this.recordValueChange(o);
                    return i.resolve();
                };
                e.prototype.isResetSupported = function() {
                    return this.options.defaultValue != null;
                };
                e.prototype.resetValueInSource = function() {
                    var e = this.options.defaultValue;
                    if (e == null) {
                        return i.reject(new Error("Default text value not set"));
                    }
                    try {
                        var t = this.getValueFromText(e);
                        var r = (0, u.parseTextValue)(this.getParam().getValue());
                        var n = this.setValueToText(r, t, false);
                        this.recordValueChange(n);
                    } catch (e) {
                        return i.reject(e);
                    }
                    return i.resolve();
                };
                e.prototype.getParam = function() {
                    var e = this.options, t = e.clip, r = e.paramIndex;
                    return t.getMGTComponent().properties[r];
                };
                e.prototype.recordValueChange = function(e) {
                    var t = this.options, r = t.history, n = t.sequence, o = t.clip, i = t.paramIndex;
                    r.recordChange(n, o, i, e);
                };
                return e;
            }(o.Property);
            var d = function(i) {
                n(e, i);
                function e(e, t, r, n) {
                    var o = i.call(this, e, t, r) || this;
                    o.fontPropertyId = n;
                    return o;
                }
                e.prototype.getValueDefinition = function() {
                    return new h();
                };
                e.prototype.getValueFromText = function(e) {
                    return (0, u.getEditText)(e);
                };
                e.prototype.setValueToText = function(e, t, r) {
                    if (typeof t !== "string") throw new a.Exception("Invalid text value");
                    if (r) throw new a.Exception("Relative value is not supported for text property");
                    var n = (0, u.getEditText)(e);
                    return new s.ChangeTextValue({
                        textContent: n
                    }, {
                        textContent: t
                    });
                };
                e.prototype.getAttributes = function() {
                    return {
                        fontPropertyId: this.fontPropertyId
                    };
                };
                return e;
            }(f);
            t.TextProperty = d;
            var h = function(e) {
                n(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "Text";
                };
                t.prototype.isValueValid = function(e) {
                    return typeof e === "string";
                };
                return t;
            }(l.ValueDefinition);
            t.TextValueDefinition = h;
            var v = function(e) {
                n(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getValueDefinition = function() {
                    return new l.SliderValueDefinition(0, 1e3, false);
                };
                t.prototype.getValueFromText = function(e) {
                    return (0, u.getFontSize)(e);
                };
                t.prototype.setValueToText = function(e, t, r) {
                    if (typeof t !== "number") throw new a.Exception("Invalid font size value");
                    var n = (0, u.getFontSize)(e);
                    if (r) t += n;
                    return new s.ChangeTextValue({
                        fontSize: n
                    }, {
                        fontSize: t
                    });
                };
                return t;
            }(f);
            t.FontSizeProperty = v;
            var g = function(i) {
                n(e, i);
                function e(e, t, r, n) {
                    var o = i.call(this, e, t, r) || this;
                    o.fontGroupId = n;
                    return o;
                }
                e.prototype.getValueDefinition = function() {
                    return new y();
                };
                e.prototype.getAttributes = function() {
                    return {
                        fontGroupId: this.fontGroupId
                    };
                };
                e.prototype.getValueFromText = function(e) {
                    return (0, u.getFontFamily)(e);
                };
                e.prototype.setValueToText = function(e, t, r) {
                    if (typeof t !== "string") throw new a.Exception("Invalid font size value");
                    if (r) throw new a.Exception("Relative value is not supported for font family property");
                    var n = (0, u.getFontFamily)(e);
                    return new s.ChangeTextValue({
                        fontName: n
                    }, {
                        fontName: t
                    });
                };
                return e;
            }(f);
            t.FontFamilyProperty = g;
            var y = function(e) {
                n(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "Font";
                };
                t.prototype.isValueValid = function(e) {
                    return typeof e === "string";
                };
                return t;
            }(l.ValueDefinition);
            var m = function(e) {
                n(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getValueDefinition = function() {
                    return new l.CheckboxValueDefinition();
                };
                t.prototype.getValueFromText = function(e) {
                    return (0, u.isFontFauxBold)(e);
                };
                t.prototype.setValueToText = function(e, t, r) {
                    if (typeof t !== "boolean") throw new a.Exception("Invalid font bold value");
                    if (r) throw new a.Exception("Relative value is not supported for font bold property");
                    var n = (0, u.isFontFauxBold)(e);
                    return new s.ChangeTextValue({
                        fontBold: n
                    }, {
                        fontBold: t
                    });
                };
                return t;
            }(f);
            t.FontBoldProperty = m;
            var P = function(e) {
                n(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getValueDefinition = function() {
                    return new l.CheckboxValueDefinition();
                };
                t.prototype.getValueFromText = function(e) {
                    return (0, u.isFontFauxItalic)(e);
                };
                t.prototype.setValueToText = function(e, t, r) {
                    if (typeof t !== "boolean") throw new a.Exception("Invalid font italic value");
                    if (r) throw new a.Exception("Relative value is not supported for font italic property");
                    var n = (0, u.isFontFauxItalic)(e);
                    return new s.ChangeTextValue({
                        fontItalic: n
                    }, {
                        fontItalic: t
                    });
                };
                return t;
            }(f);
            t.FontItalicProperty = P;
            var C = [ u.FontVariant.normal, u.FontVariant.allCaps, u.FontVariant.smallCaps ];
            var T = function(o) {
                n(e, o);
                function e(e, t, r) {
                    var n = o.call(this, e, t, r) || this;
                    n.definition = new l.DropdownValueDefinition(C);
                    return n;
                }
                e.prototype.getValueDefinition = function() {
                    return this.definition;
                };
                e.prototype.getValueFromText = function(e) {
                    var t = (0, u.getFontFauxVariant)(e);
                    for (var r = 0; r < C.length; r++) {
                        if (t === C[r]) {
                            return r + 1;
                        }
                    }
                    throw new a.Exception("Font variant value is not in options");
                };
                e.prototype.setValueToText = function(e, t, r) {
                    if (!this.definition.isValueValid(t)) throw new a.Exception("Invalid font variant value");
                    if (r) throw new a.Exception("Relative value is not supported for font variant property");
                    var n = (0, u.getFontFauxVariant)(e);
                    var o = t - 1;
                    var i = C[o];
                    return new s.ChangeTextValue({
                        fontVariant: n
                    }, {
                        fontVariant: i
                    });
                };
                return e;
            }(f);
            t.FontVariantProperty = T;
        },
        6408: function(e, t, r) {
            "use strict";
            var d = r(9185);
            t.__esModule = true;
            t.SequenceSelectionEditor = void 0;
            var h = r(9008);
            var f = r(5802);
            var l = r(5526);
            var n = r(1115);
            var v = r(7521);
            var g = r(2171);
            var i = r(924);
            var a = r(8711);
            var o = r(1186);
            var c = r(9860);
            var u = r(9388);
            var y = r(4666);
            var s = function() {
                function e(e, t, r, n, o) {
                    this.project = null;
                    this.sequenceId = 0;
                    this.itemNodeIds = [];
                    this.editors = null;
                    this.clipTreeBuilder = new a.ClipTreeBuilder(e, t, r, o);
                    this.events = t;
                    this.presets = n;
                    this.history = o;
                }
                e.prototype.initialize = function(e, t) {
                    var r = this;
                    this.project = (0, y.projectRef)(e);
                    this.sequenceId = t.id;
                    var n = t.getSelection();
                    var o = this.getEditableClips(t, n);
                    this.itemNodeIds = [];
                    for (var i = 0, a = n; i < a.length; i++) {
                        var u = a[i];
                        this.itemNodeIds.push(u.nodeId);
                    }
                    if (o.length > m) {
                        this.editors = {
                            valid: false,
                            error: new h.UserError("Too many clips selected. Select ".concat(m, " or less."))
                        };
                        return d.resolve();
                    }
                    var s = this.buildSingleEditor(o);
                    var l = this.buildPropertyTree(t, o, s);
                    var c = this.buildEditorState(t, n, o, l);
                    var p = new v.SelectionEditor(c, l, s);
                    var f = new g.ColorEditor(this.events, this.history, t, o, l);
                    return p.initialize().then(function() {
                        return f.initialize();
                    }).then(function() {
                        r.editors = {
                            valid: true,
                            selectionEditor: p,
                            colorEditor: f
                        };
                    });
                };
                e.prototype.getHistory = function() {
                    return this.history;
                };
                e.prototype.getProjectRef = function() {
                    return this.project;
                };
                e.prototype.isEqualToSelection = function(e, t) {
                    if (this.project == null || !(0, y.isSameProject)(this.project, (0, 
                    y.projectRef)(e))) return false;
                    if (this.sequenceId !== t.id) return false;
                    var r = t.getSelection();
                    if (this.itemNodeIds.length !== r.length) return false;
                    for (var n = 0; n < this.itemNodeIds.length; n++) {
                        if (this.itemNodeIds[n] !== r[n].nodeId) return false;
                    }
                    return true;
                };
                e.prototype.serialize = function() {
                    var e = this.getEditors();
                    if (!e.valid) throw e.error;
                    return e.selectionEditor.serialize();
                };
                e.prototype.update = function() {
                    var e = this.getEditors();
                    if (!e.valid) return d.resolve();
                    var t = e.selectionEditor, r = e.colorEditor;
                    return t.update().then(function() {
                        return r.update();
                    });
                };
                e.prototype.getPropertyTree = function() {
                    var e = this.getEditors();
                    if (!e.valid) throw e.error;
                    return e.selectionEditor.getPropertyTree();
                };
                e.prototype.getEditableClips = function(e, t) {
                    var r = [];
                    for (var n = 0, o = t; n < o.length; n++) {
                        var i = o[n];
                        if (this.clipTreeBuilder.isClipEditable(i)) {
                            r.push(i);
                        }
                    }
                    return r;
                };
                e.prototype.buildPropertyTree = function(e, t, r) {
                    var n = null;
                    if (t.length == 0) return f.PropertyTreeNode.createRootNode();
                    for (var o = 0; o < t.length; o++) {
                        var i = t[o];
                        var a = this.clipTreeBuilder.buildClipTree(i, e);
                        if (n == null) {
                            n = a;
                        } else {
                            var u = (0, l.getPropertyTreeIntersection)(n, a);
                            if (u) n = u;
                        }
                    }
                    if (n == null) return f.PropertyTreeNode.createRootNode();
                    this.linkAggregatedTextProperties(n);
                    this.addPresetProperty(n, r);
                    return n;
                };
                e.prototype.addPresetProperty = function(e, t) {
                    var r;
                    var n = e.findChildByName("Precomp Settings");
                    if (!n) return;
                    var o = (r = t === null || t === void 0 ? void 0 : t.getSourceIdentifier()) !== null && r !== void 0 ? r : "";
                    n.property = new i.PresetProperty(this.events, n.name, this.history, this.presets, e, o);
                };
                e.prototype.linkAggregatedTextProperties = function(e) {
                    function s(e, t) {
                        var r;
                        if (t != null && e.property instanceof c.AggregateProperty) {
                            var n = p(e.property);
                            if (n.length === 0) return;
                            var o = (0, l.findPropertyTreeNode)(t, function(e) {
                                if (e.property instanceof c.AggregateProperty) {
                                    return P(e.property, n);
                                } else {
                                    return false;
                                }
                            });
                            if (o != null) {
                                e.property.setAttributes({
                                    fontPropertyId: (r = o.property) === null || r === void 0 ? void 0 : r.id
                                });
                            }
                            return;
                        }
                        for (var i = 0, a = e.children; i < a.length; i++) {
                            var u = a[i];
                            s(u, e);
                        }
                    }
                    s(e, null);
                };
                e.prototype.buildSingleEditor = function(e) {
                    if (e.length === 0) return null;
                    var t = new o.Clip(e[0]);
                    return new n.SingleItemEditor(this.events, t);
                };
                e.prototype.buildEditorState = function(e, t, r, n) {
                    var o = t.length > 0;
                    for (var i = 0, a = t; i < a.length; i++) {
                        var u = a[i];
                        if (u.mediaType !== "Audio") {
                            o = false;
                            break;
                        }
                    }
                    var s = false;
                    for (var l = 0, c = n.children; l < c.length; l++) {
                        var p = c[l];
                        if (p.type === f.PropertyTreeNodeType.CaptionGroup) {
                            s = true;
                            break;
                        }
                    }
                    return {
                        numSelectedItems: r.length,
                        activeFrameSize: [ e.frameSizeHorizontal, e.frameSizeVertical ],
                        soundApplyOptions: {
                            replaceable: o
                        },
                        captionsApplyOptions: {
                            replaceable: s
                        }
                    };
                };
                e.prototype.getEditors = function() {
                    if (this.editors == null) {
                        throw new h.Exception("Selection editor is not initialized");
                    }
                    return this.editors;
                };
                return e;
            }();
            t.SequenceSelectionEditor = s;
            var m = 8;
            function p(e) {
                var t = [];
                for (var r = 0, n = e.getAggregatedProperties(); r < n.length; r++) {
                    var o = n[r];
                    var i = o.getAttributes();
                    var a = i === null || i === void 0 ? void 0 : i.fontPropertyId;
                    if (typeof a === "string") {
                        t.push(a);
                    }
                }
                return t;
            }
            function P(e, r) {
                return (0, u.every)(e.getAggregatedProperties(), function(t) {
                    return (0, u.some)(r, function(e) {
                        return e === t.id;
                    });
                });
            }
        },
        2613: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.AppEvents = void 0;
            var n = r(6085);
            var o = r(2883);
            var i = r(8459);
            var s = r(8537);
            var a = r(3547);
            var l = r(4666);
            var c = r(3745);
            var u = function() {
                function e(e, t) {
                    var u = this;
                    this.initialized = false;
                    this.panelEvents = new n.CEPEvents();
                    this.selectionScheduler = new p();
                    this.projectScheduler = new p();
                    this.sequenceScheduler = new p();
                    this.changedProjectIds = [];
                    this.onSelectionChanged = function() {
                        if ($._scSelectionPushBound) return;
                        if ($._scSuppressHostEvents) return;
                        u.selectionScheduler.schedule();
                        a.globalLock.wait(function() {
                            if ($._scSelectionPushBound || $._scSuppressHostEvents || !u.selectionScheduler.isPending()) return;
                            u.selectionScheduler.execute();
                            (0, s.executeEventHandler)(function() {
                                u.openProjects.update();
                                (0, c.settleSync)(u.editorManager.updateSelectionEditor());
                            });
                        });
                    };
                    this.onProjectChanged = function(e) {
                        if ($._scSuppressHostEvents) return;
                        u.noteChangedProjectId(e.projectID);
                        u.projectScheduler.schedule();
                        a.globalLock.wait(function() {
                            if ($._scSuppressHostEvents || !u.projectScheduler.isPending()) return;
                            u.projectScheduler.execute();
                            var a = (0, i.drain)(u.changedProjectIds);
                            (0, s.executeEventHandler)(function() {
                                u.openProjects.update();
                                for (var e = 0, t = a; e < t.length; e++) {
                                    var r = t[e];
                                    for (var n = 0, o = (0, l.getProjectRefsById)(r); n < o.length; n++) {
                                        var i = o[n];
                                        u.undoStack.noteProjectChanged(i);
                                        u.reconcileProject(i);
                                    }
                                }
                                if (!($._scSelectionPushBound === true && !$._scLastBuiltSig)) {
                                    (0, c.settleSync)(u.editorManager.updateSelectionEditor());
                                }
                            });
                        });
                    };
                    this.onSequenceActivated = function() {
                        if ($._scSuppressHostEvents) return;
                        (0, s.executeEventHandler)(function() {
                            var e = app.project;
                            if (e != null) (0, l.rememberSequenceActivation)(e);
                        });
                        u.sequenceScheduler.schedule();
                        a.globalLock.wait(function() {
                            if ($._scSuppressHostEvents || !u.sequenceScheduler.isPending()) return;
                            u.sequenceScheduler.execute();
                            (0, s.executeEventHandler)(function() {
                                var e = app.project;
                                if (e == null) return;
                                var t = (0, l.projectRef)(e);
                                u.openProjects.update();
                                if (u.openProjects.isOpen(t)) {
                                    u.reconcileProject(t);
                                }
                                if (!$._scSelectionPushBound) {
                                    (0, c.settleSync)(u.editorManager.updateSelectionEditor());
                                }
                            });
                            (0, s.executeEventHandler)(function() {
                                return u.panelEvents.notifySequenceActivated();
                            });
                        });
                    };
                    this.onProjectClosed = function(e) {
                        u.undoStack.closeProject(e.project);
                        (0, l.forgetSequenceActivation)(e.project);
                    };
                    this.openProjects = new f(this.onProjectClosed);
                    this.editorManager = e;
                    this.undoStack = t;
                }
                e.prototype.subscribe = function() {
                    if (this.initialized) return;
                    this.initialized = true;
                    app.addEventListener("onActiveSequenceSelectionChanged", this.onSelectionChanged);
                    app.addEventListener("onProjectChanged", this.onProjectChanged);
                    app.addEventListener("onSequenceActivated", this.onSequenceActivated);
                };
                e.prototype.unsubscribe = function() {
                    if (!this.initialized) return;
                    this.initialized = false;
                    app.removeEventListener("onActiveSequenceSelectionChanged", this.onSelectionChanged);
                    app.removeEventListener("onProjectChanged", this.onProjectChanged);
                    app.removeEventListener("onSequenceActivated", this.onSequenceActivated);
                    (0, l.clearSequenceActivation)();
                };
                e.prototype.noteChangedProjectId = function(e) {
                    for (var t = 0; t < this.changedProjectIds.length; t++) {
                        if (this.changedProjectIds[t] === e) {
                            this.changedProjectIds.splice(t, 1);
                            break;
                        }
                    }
                    this.changedProjectIds.push(e);
                };
                e.prototype.reconcileProject = function(e) {
                    try {
                        this.undoStack.reconcile(e);
                    } catch (e) {
                        (0, o.reportDiagnostic)("Failed to reconcile the undo stack", {
                            error: (0, o.describeError)(e)
                        });
                    }
                };
                return e;
            }();
            t.AppEvents = u;
            var p = function() {
                function e() {
                    this.pending = false;
                }
                e.prototype.schedule = function() {
                    this.pending = true;
                };
                e.prototype.execute = function() {
                    this.pending = false;
                };
                e.prototype.isPending = function() {
                    return this.pending;
                };
                return e;
            }();
            var f = function() {
                function e(e) {
                    this.onClose = e;
                    this.openProjects = {};
                    this.update();
                }
                e.prototype.isOpen = function(e) {
                    return this.openProjects[(0, l.projectRefKey)(e)] != null;
                };
                e.prototype.update = function() {
                    var e = d();
                    for (var t in this.openProjects) {
                        if (e[t] == null) this.onClose({
                            project: this.openProjects[t]
                        });
                    }
                    this.openProjects = e;
                };
                return e;
            }();
            function d() {
                var e = {};
                for (var t = 0; t < app.projects.numProjects; t++) {
                    var r = (0, l.projectRef)(app.projects[t]);
                    e[(0, l.projectRefKey)(r)] = r;
                }
                return e;
            }
        },
        1955: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.SCExternalObject = void 0;
            var u = function() {
                function t(e) {
                    this.externalObject = null;
                    this.supportFiles = e;
                }
                t.prototype.load = function() {
                    this.externalObject = {};
                };
                t.prototype.getAeGraphicParams = function(e) {
                    var key = String(e || "").replace(/\\/g, "/").toLowerCase();
                    var cached = (typeof $._scGraphicParamsCache === "object" && $._scGraphicParamsCache)
                        ? $._scGraphicParamsCache[key]
                        : null;
                    if (cached == null) {
                        throw new Error("SC_MISSING_AEG:" + e);
                    }
                    return cached;
                };
                t.prototype.normalizeString = function(e) {
                    return String(e || "");
                };
                t.prototype.normalizeFilePath = function(e) {
                    if (!e) return "";
                    var raw = String(e);
                    try {
                        var f = new File(raw);
                        if (f && f.fsName) raw = String(f.fsName);
                    } catch (err) {}
                    return raw.replace(/\\/g, "/").toLowerCase();
                };
                t.prototype.getPalettes = function() {
                    return { predefined: [], user: [], similar: [] };
                };
                t.prototype.savePalette = function() {};
                t.prototype.deletePalette = function() {};
                t.prototype.getPropertyTreePresets = function() {
                    return [];
                };
                t.prototype.savePropertyTreePreset = function() {};
                t.prototype.deletePropertyTreePreset = function() {};
                t.prototype.checkDependencies = function() {};
                return t;
            }();
            t.SCExternalObject = u;
        },
        6265: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.GraphicParams = void 0;
            var r = function() {
                function e(e) {
                    this.externalObject = e;
                    this.graphicParamsCache = {};
                }
                e.prototype.getGraphicParams = function(e) {
                    if (this.graphicParamsCache[e] == null) {
                        var t = this.externalObject.getAeGraphicParams(e);
                        if (t != null) {
                            this.graphicParamsCache[e] = t;
                        }
                    }
                    return this.graphicParamsCache[e];
                };
                return e;
            }();
            t.GraphicParams = r;
        },
        9921: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.EditorImpl = void 0;
            var n = r(2883);
            var a = r(3745);
            var u = r(3547);
            var i = function() {
                function e(e) {
                    this.editor = e;
                }
                e.prototype.getSerializedState = function() {
                    return this.editor.getSerializedState();
                };
                e.prototype.getPropertyValues = function() {
                    return this.editor.getPropertyValues();
                };
                e.prototype.setPropertyValue = function(e, t, r, n, i) {
                    var o = this;
                    u.globalLock.require(function() {
                        if (n != null) {
                            o.editor.startUndoGroup(n);
                        }
                        (0, a.settleSync)(o.editor.setPropertyValue(e, t, r, i));
                        if (n != null) {
                            o.editor.touchUndoGroup(n);
                        }
                    });
                };
                e.prototype.resetPropertyValue = function(e) {
                    var t = this;
                    u.globalLock.require(function() {
                        (0, a.settleSync)(t.editor.resetPropertyValue(e));
                    });
                };
                e.prototype.callPropertyAction = function(e, t, r, n) {
                    var o = this;
                    var i;
                    u.globalLock.require(function() {
                        if (n != null) {
                            o.editor.startUndoGroup(n);
                        }
                        i = (0, a.settleSync)(o.editor.callPropertyAction(e, t, r));
                        if (n != null) {
                            o.editor.touchUndoGroup(n);
                        }
                    });
                    return i;
                };
                e.prototype.saveUserPalette = function(e, t) {
                    (0, a.settleSync)(this.editor.saveUserPalette(e, t));
                };
                e.prototype.removeUserPalette = function(e) {
                    (0, a.settleSync)(this.editor.removeUserPalette(e));
                };
                e.prototype.endUndoGroup = function(e) {
                    var t = this;
                    u.globalLock.wait(function() {
                        try {
                            t.editor.endUndoGroup(e);
                        } catch (e) {
                            (0, n.reportDiagnostic)("Skipped ending a stale undo group", {
                                error: (0, n.describeError)(e)
                            });
                        }
                    });
                };
                e.prototype.undo = function(e) {
                    var t = this;
                    var r;
                    u.globalLock.require(function() {
                        r = t.editor.undo(e);
                    });
                    return r;
                };
                e.prototype.redo = function(e) {
                    var t = this;
                    var r;
                    u.globalLock.require(function() {
                        r = t.editor.redo(e);
                    });
                    return r;
                };
                return e;
            }();
            t.EditorImpl = i;
        },
        3547: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.globalLock = void 0;
            var n = r(9008);
            var o = function() {
                function e() {
                    this.locked = false;
                    this.waiting = [];
                }
                e.prototype.wait = function(e) {
                    if (this.locked) {
                        this.waiting.push(e);
                        return false;
                    } else {
                        this.execute(e);
                        return true;
                    }
                };
                e.prototype["try"] = function(e) {
                    if (this.locked) {
                        return false;
                    } else {
                        this.execute(e);
                        return true;
                    }
                };
                e.prototype.require = function(e) {
                    if (!this["try"](e)) {
                        throw new n.Exception("Unable to acquire lock");
                    }
                };
                e.prototype.execute = function(e) {
                    this.locked = true;
                    var t;
                    var r = false;
                    try {
                        e();
                    } catch (e) {
                        t = e;
                        r = true;
                    }
                    try {
                        this.flush();
                    } catch (e) {
                        if (!r) throw e;
                    }
                    if (r) throw t;
                };
                e.prototype.flush = function() {
                    var t;
                    var r = false;
                    try {
                        while (this.waiting.length > 0) {
                            var e = 0;
                            for (;e < this.waiting.length; e++) {
                                try {
                                    this.waiting[e]();
                                } catch (e) {
                                    if (!r) {
                                        t = e;
                                        r = true;
                                    }
                                }
                            }
                            this.waiting.splice(0, e);
                        }
                    } finally {
                        this.locked = false;
                    }
                    if (r) throw t;
                };
                return e;
            }();
            t.globalLock = new o();
        },
        1091: function(e, t, r) {
            "use strict";
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.BrowserPlugin = void 0;
            var o = r(5842);
            var a = r(1955);
            var s = r(2613);
            var l = r(9401);
            var c = r(6202);
            var p = r(6265);
            var f = r(4442);
            var d = r(3284);
            var h = r(9921);
            var g = r(3745);
            var m = function(t) {
                n(e, t);
                function e() {
                    var e = t !== null && t.apply(this, arguments) || this;
                    e.externalObject = new a.SCExternalObject(e.supportFiles);
                    e.undoStack = new c.SharedUndoStack();
                    e.graphicParams = new p.GraphicParams(e.externalObject);
                    e.paletteStorage = new f.UserPaletteStorage(e.externalObject);
                    e.presetStorage = new d.UserPresetStorage(e.externalObject);
                    e.editorManager = new l.EditorManager(e.externalObject, e.graphicParams, e.undoStack, e.paletteStorage, e.presetStorage);
                    e.events = new s.AppEvents(e.editorManager, e.undoStack);
                    e.raw = {
                        editor: new h.EditorImpl(e.editorManager),
                        graphicParams: e.graphicParams,
                        externalObject: e.externalObject,
                        helpers: {
                            trackUtils: r(4155),
                            pproUtils: r(4530),
                            mogrtUtils: r(3575),
                            clipUtils: r(5132),
                            clipLocUtils: r(1413),
                            timeUtils: r(8234),
                            fpsUtils: r(9923),
                            trackPosUtils: r(962),
                            snapshotUtils: r(5194),
                            binUtils: r(4666)
                        }
                    };
                    return e;
                }
                e.prototype.initPlugin = function() {
                    if (typeof qe === "undefined" || !qe || !qe.project) app.enableQE();
                    this.externalObject.load();
                    this.externalObject.checkDependencies();
                    this.events.subscribe();
                    (0, g.settleSync)(this.editorManager.updateSelectionEditor());
                };
                e.prototype.destroy = function() {
                    t.prototype.destroy.call(this);
                    this.events.unsubscribe();
                };
                return e;
            }(o.Plugin);
            t.BrowserPlugin = m;
        },
        4442: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.UserPaletteStorage = void 0;
            var n = r(2722);
            var o = function() {
                function e(e) {
                    this.externalObject = e;
                }
                e.prototype.getPalettes = function(e, t) {
                    var r = this.externalObject.getPalettes(e, t), n = r.predefined, o = r.user, i = r.similar;
                    return {
                        user: a(o),
                        product: a(n),
                        similar: a(i)
                    };
                };
                e.prototype.addUserPalette = function(e) {
                    this.externalObject.savePalette(u(e));
                };
                e.prototype.removeUserPalette = function(e) {
                    this.externalObject.deletePalette(e);
                };
                return e;
            }();
            t.UserPaletteStorage = o;
            function a(e) {
                var t = [];
                for (var r = 0, n = e; r < n.length; r++) {
                    var o = n[r];
                    t.push(i(o));
                }
                return t;
            }
            function i(e) {
                var t = [];
                for (var r in e.colors) {
                    t.push([ r, e.colors[r] ]);
                }
                return new n.Palette(e.id, e.name, e.groupId, new n.ColorMap(t));
            }
            function u(e) {
                var t = {};
                for (var r = 0, n = e.getColors().getEntries(); r < n.length; r++) {
                    var o = n[r], i = o[0], a = o[1];
                    t[i] = a;
                }
                return {
                    name: e.getName(),
                    groupId: e.getGroupId(),
                    colors: t
                };
            }
        },
        3284: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.UserPresetStorage = void 0;
            var n = r(6373);
            var o = function() {
                function e(e) {
                    this.externalObject = e;
                }
                e.prototype.getPresets = function() {
                    var e = this.externalObject.getPropertyTreePresets();
                    return i(e);
                };
                e.prototype.savePreset = function(e) {
                    var t = u(e);
                    this.externalObject.savePropertyTreePreset(t);
                };
                e.prototype.deletePreset = function(e) {
                    this.externalObject.deletePropertyTreePreset(e);
                };
                e.prototype.deleteAllPresets = function() {
                    var e = this.externalObject.getPropertyTreePresets();
                    for (var t = 0, r = e; t < r.length; t++) {
                        var n = r[t];
                        this.externalObject.deletePropertyTreePreset(n.id);
                    }
                };
                return e;
            }();
            t.UserPresetStorage = o;
            function i(e) {
                var t = [];
                for (var r = 0, n = e; r < n.length; r++) {
                    var o = n[r];
                    t.push(a(o));
                }
                return t;
            }
            function a(e) {
                var t = e.value;
                return new n.TreePreset(e.id, t.name, t.mogrtName, t.tree);
            }
            function u(e) {
                return {
                    id: e.getId(),
                    value: {
                        name: e.getName(),
                        mogrtName: e.getMogrtName(),
                        tree: e.getSerializedTree()
                    }
                };
            }
        },
        1065: function(e, r, t) {
            "use strict";
            r.__esModule = true;
            r.ProjectGroups = r.MAX_UNDO_GROUPS = void 0;
            var a = t(2883);
            var u = t(4666);
            var y = t(4016);
            r.MAX_UNDO_GROUPS = 1e3;
            var n = function() {
                function e(e, t) {
                    this.pending = null;
                    this.pendingSeal = null;
                    this.applied = [];
                    this.undone = [];
                    this.lastObserved = null;
                    this.missingReported = false;
                    this.effect = {
                        kind: "none"
                    };
                    this.bootstrap = null;
                    this.bootstrapKnown = false;
                    this.project = e;
                    this.stateBin = t;
                }
                e.prototype.record = function(e) {
                    this.undone = [];
                    this.applied.push(e);
                    if (this.applied.length > r.MAX_UNDO_GROUPS) {
                        var t = this.applied[0];
                        this.applied = this.applied.slice(-r.MAX_UNDO_GROUPS);
                        if (t.changes != null) {
                            (0, a.reportDiagnostic)("Dropped an applied undo group's changes past the tracked window", {
                                token: t.token,
                                kind: t.kind,
                                tracked: r.MAX_UNDO_GROUPS
                            });
                        }
                    }
                    this.lastObserved = {
                        kind: "token",
                        token: e.token,
                        form: e.kind === "value" || e.abandoned ? "open" : "done"
                    };
                };
                e.prototype.truncateRedoBranch = function() {
                    this.undone = [];
                };
                e.prototype.recordUndone = function(e) {
                    this.replay(e, false);
                    this.undone.push(e);
                };
                e.prototype.recordAbove = function(e, t) {
                    var r = -1;
                    for (var n = 0; n < this.undone.length; n++) if (this.undone[n].token === t) r = n;
                    this.undone.splice(r + 1, 0, e);
                };
                e.prototype.topApplied = function() {
                    return this.applied.length > 0 ? this.applied[this.applied.length - 1].token : null;
                };
                e.prototype.holdsToken = function(e) {
                    if (this.pending != null && this.pending.token === e) return true;
                    return this.pendingSeal != null && this.pendingSeal.token === e;
                };
                e.prototype.setBootstrap = function(e) {
                    this.bootstrap = e;
                    this.bootstrapKnown = true;
                };
                e.prototype.knowsBootstrap = function() {
                    return this.bootstrapKnown;
                };
                e.prototype.bootstrapFloor = function() {
                    var e;
                    return (e = this.bootstrap) !== null && e !== void 0 ? e : 0;
                };
                e.prototype.find = function(e) {
                    var t = this.all();
                    for (var r = 0; r < t.length; r++) if (t[r].token === e) return t[r];
                    return null;
                };
                e.prototype.position = function(e) {
                    var t = this.all();
                    for (var r = 0; r < t.length; r++) if (t[r].token === e) return r;
                    return -1;
                };
                e.prototype.isEmpty = function() {
                    return this.applied.length === 0 && this.undone.length === 0;
                };
                e.prototype.forgetAll = function() {
                    this.applied = [];
                    this.undone = [];
                    this.lastObserved = null;
                };
                e.prototype.moveAllUndone = function() {
                    while (this.applied.length > 0) {
                        var e = this.applied.pop();
                        this.undone.unshift(e);
                        this.replay(e, false);
                    }
                    this.lastObserved = null;
                };
                e.prototype.describe = function() {
                    var e;
                    var t = [];
                    t.push("name=" + ((e = this.stateBin.readRaw()) !== null && e !== void 0 ? e : "missing"));
                    t.push("applied=" + this.applied.length + this.tokens(this.applied));
                    t.push("undone=" + this.undone.length + this.tokens(this.undone));
                    t.push("pending=" + (this.pending != null ? this.pending.kind : "no"));
                    t.push("seal=" + (this.pendingSeal != null ? "yes" : "no"));
                    return t.join(" ");
                };
                e.prototype.tokens = function(e) {
                    var t = [];
                    for (var r = 0; r < e.length; r++) {
                        t.push(e[r].token + ":" + e[r].kind + (e[r].abandoned ? "!" : ""));
                    }
                    return "[" + t.join(" ") + "]";
                };
                e.prototype.all = function() {
                    return this.applied.concat(this.undone);
                };
                e.prototype.reconcile = function(e, t) {
                    if (t === void 0) {
                        t = null;
                    }
                    this.effect = {
                        kind: "none"
                    };
                    this.reconcileInto(e, t);
                    return this.effect;
                };
                e.prototype.reconcileInto = function(e, t) {
                    var r = this.stateBin.read();
                    if (r == null) {
                        if (this.isEmpty() && (this.pending == null || !this.pending.renamed)) return;
                        if (this.stateBin.presence() === "missing" && (0, u.getProjectByRef)(this.project) != null) {
                            var n = t != null ? t() : null;
                            if (n != null && n <= this.bootstrapFloor()) {
                                if (this.applied.length > 0 && !this.missingReported) {
                                    (0, a.reportDiagnostic)("Undo state bin is gone; the cursor is below every recorded group", {
                                        project: this.project.id,
                                        reverting: this.applied.length
                                    });
                                    this.missingReported = true;
                                }
                                this.moveAllUndone();
                                return;
                            }
                            if (this.applied.length > 0 && !this.missingReported) {
                                (0, a.reportDiagnostic)("Undo state bin reads as gone but the projection does not agree; forgetting, not reverting", {
                                    project: this.project.id,
                                    projection: n,
                                    floor: this.bootstrapFloor(),
                                    kept: this.applied.length
                                });
                                this.missingReported = true;
                            }
                        }
                        if (this.applied.length > 0 && !this.missingReported) {
                            (0, a.reportDiagnostic)("Undo state bin is missing or renamed; forgetting this project's undo groups", {
                                project: this.project.id
                            });
                            this.missingReported = true;
                        }
                        this.forgetAll();
                        return;
                    }
                    this.missingReported = false;
                    if (r.kind === "token" && this.holdsToken(r.token)) return;
                    var o = this.lastObserved;
                    if (r.kind === "token" && r.form === "open") {
                        var i = this.find(r.token);
                        if (i != null && i.kind === "step" && !i.abandoned) {
                            this.settleInside(i, o, e);
                            return;
                        }
                    }
                    this.moveTo(r);
                };
                e.prototype.settleInside = function(e, t, r) {
                    var n;
                    var o = this.position(e.token);
                    var i = t == null ? null : ((n = this.positionOf(t)) !== null && n !== void 0 ? n : -1);
                    var a = t != null && t.kind === "token" && i != null && i >= o && !(t.token === e.token && t.form === "open");
                    var u = t != null && i != null && i < o;
                    if (r == null || !a && !u) {
                        this.abandon(e, r == null ? "project not active" : "entry not witnessed");
                        this.moveTo({
                            kind: "token",
                            token: e.token,
                            form: "open"
                        });
                        return;
                    }
                    var s = a ? null : (0, y.doneName)(e.token);
                    var l = (0, y.openName)(e.token);
                    var c = e.stepBudget + 1;
                    var p = true;
                    var f = 0;
                    while (p && c-- > 0) {
                        var d = this.stateBin.readRaw();
                        if (d == null) break;
                        if (a ? d !== l : d === s) break;
                        p = a ? r.undo() : r.redo();
                        if (p) {
                            f++;
                            this.effect = {
                                kind: "walked",
                                direction: a ? "undo" : "redo"
                            };
                        }
                    }
                    var h = this.stateBin.readRaw();
                    var v = h != null && (a ? h !== l : h === s);
                    if (!v) {
                        this.abandon(e, "walk stopped", {
                            direction: a ? "undo" : "redo",
                            stepsWalked: f
                        });
                    }
                    var g = this.stateBin.read();
                    if (g == null) {
                        this.forgetAll();
                        return;
                    }
                    this.moveTo(g);
                };
                e.prototype.abandon = function(e, t, r) {
                    if (e.abandoned) return;
                    e.abandoned = true;
                    var n = {
                        token: e.token,
                        reason: t
                    };
                    if (r != null) {
                        for (var o in r) n[o] = r[o];
                    }
                    (0, a.reportDiagnostic)("Abandoned a half-done undo group", n);
                };
                e.prototype.moveTo = function(e) {
                    var t = this.positionOf(e);
                    var r = t == null ? 0 : t + 1;
                    while (this.applied.length > r) {
                        var n = this.applied.pop();
                        this.undone.unshift(n);
                        this.replay(n, false);
                    }
                    while (this.applied.length < r && this.undone.length > 0) {
                        var n = this.undone.shift();
                        this.applied.push(n);
                        this.replay(n, true);
                    }
                    this.lastObserved = e;
                };
                e.prototype.positionOf = function(e) {
                    if (e.kind !== "token") return null;
                    var t = this.position(e.token);
                    return t < 0 ? null : t;
                };
                e.prototype.replay = function(t, r) {
                    if (t.kind !== "value" || t.changes == null) return;
                    this.effect = {
                        kind: "moved"
                    };
                    try {
                        if (r) t.changes.applyAll(); else t.changes.revertAll();
                    } catch (e) {
                        (0, a.reportDiagnostic)("Failed to replay a parameter change group", {
                            token: t.token,
                            apply: r,
                            error: (0, a.describeError)(e)
                        });
                    }
                };
                return e;
            }();
            r.ProjectGroups = n;
        },
        6202: function(e, t, r) {
            "use strict";
            var s = r(9185);
            t.__esModule = true;
            t.SharedUndoStack = void 0;
            var l = r(9008);
            var n = r(6258);
            var c = r(4530);
            var f = r(2883);
            var d = r(4666);
            var o = r(1153);
            var i = r(1065);
            var u = r(4016);
            var a = r(3128);
            var p = 256;
            function h(e, t) {
                var r;
                try {
                    var n = e.getMGTComponent();
                    return n != null ? ((r = n.properties[t]) !== null && r !== void 0 ? r : null) : null;
                } catch (e) {
                    return null;
                }
            }
            var v = function() {
                function e() {
                    this.projects = new o.RefKeyedStore();
                    this.changeSequence = {};
                    this.changeCounter = 0;
                    this.pendingRetry = null;
                    this.lastForeignPress = null;
                }
                e.prototype.executeGroup = function(t, e) {
                    this.startGroup(t);
                    try {
                        e();
                    } catch (e) {
                        this.abortGroup(t);
                        throw e;
                    }
                    this.endGroup(t);
                };
                e.prototype.startGroup = function(e) {
                    var t = this.groupsFor(e);
                    if (t.pending != null) {
                        this.discardPending(t);
                        throw new l.Exception("An undo group has been left open by a previous operation. Press OK to fix this.");
                    }
                    if ((0, d.findACBinDeep)(this.openProject(e).rootItem).kind === "ambiguous") {
                        throw new l.Exception(d.AMBIGUOUS_AC_BINS_MESSAGE);
                    }
                    this.resolvePendingSeal(t, "open");
                    var r = (0, a.nextToken)();
                    this.noteBootstrap(t);
                    var n = this.tryReadIndex(e);
                    try {
                        t.stateBin.rename((0, u.openName)(r));
                    } catch (e) {
                        if (!this.stepRenameLanded(t, r, n)) throw e;
                        (0, f.reportDiagnostic)("A step group's open rename read back stale; it landed", {
                            token: r,
                            error: (0, f.describeError)(e)
                        });
                    }
                    t.truncateRedoBranch();
                    t.pending = {
                        token: r,
                        kind: "step",
                        changes: null,
                        startIndex: n,
                        tempBin: null,
                        renamed: true
                    };
                };
                e.prototype.endGroup = function(e) {
                    var t = this.groupsFor(e);
                    var r = t.pending;
                    if (r == null || r.kind !== "step") {
                        throw new l.Exception("No undo group has been started.");
                    }
                    try {
                        this.checkCurrentProject(e);
                    } catch (e) {
                        this.discardPending(t);
                        throw e;
                    }
                    t.pending = null;
                    this.removeTempBin(r);
                    try {
                        t.stateBin.rename((0, u.doneName)(r.token));
                    } catch (e) {
                        t.pendingSeal = {
                            token: r.token,
                            startIndex: r.startIndex
                        };
                        (0, f.reportDiagnostic)("Deferred an undo group's closing rename", {
                            error: (0, f.describeError)(e)
                        });
                        return;
                    }
                    this.recordStepGroup(t, r.token, r.startIndex);
                };
                e.prototype.abortGroup = function(e) {
                    var t = this.groupsFor(e);
                    var r = t.pending;
                    if (r == null) return;
                    t.pending = null;
                    try {
                        var n = this.stepperFor(e);
                        var o = r.startIndex != null ? this.readIndex(e) - r.startIndex : p;
                        var i = Math.max(o, 0) + 1;
                        while (t.stateBin.readRaw() === (0, u.openName)(r.token) && i-- > 0) {
                            if (!n.undo()) break;
                        }
                        var a = t.stateBin.readRaw();
                        if (a != null && a !== (0, u.openName)(r.token)) {
                            r.tempBin = null;
                            try {
                                this.preventRedo(e);
                            } catch (e) {
                                (0, f.reportDiagnostic)("Rolled back an undo group but could not block redoing it", {
                                    error: (0, f.describeError)(e)
                                });
                            }
                        } else {
                            (0, f.reportDiagnostic)("An undo group rollback did not reach the start of the group", {
                                token: r.token,
                                binReadable: a != null
                            });
                            this.removeTempBin(r);
                            this.recordAbandoned(t, r.token);
                        }
                    } catch (e) {
                        (0, f.reportDiagnostic)("Failed to roll back an undo group", {
                            error: (0, f.describeError)(e)
                        });
                        this.removeTempBin(r);
                        this.recordAbandoned(t, r.token);
                    }
                };
                e.prototype.getTempBin = function(e) {
                    var t = this.groupsFor(e);
                    var r = t.pending;
                    if (r == null || r.kind !== "step") return null;
                    if (r.tempBin == null) {
                        r.tempBin = (0, d.getOrCreateACBin)(this.openProject(e)).createBin(a.TEMP_BIN_PREFIX + r.token);
                    }
                    return r.tempBin;
                };
                e.prototype.preventRedo = function(e) {
                    var t = this.openProject(e);
                    var r = (0, d.getOrCreateACBin)(t);
                    r.renameBin(r.name);
                    var n = (0, d.getQEProject)(t, true);
                    if (!this.undoOnce(n)) {
                        (0, f.reportDiagnostic)("Could not undo the redo-blocking step", {
                            undoStackIndex: n.undoStackIndex()
                        });
                    }
                };
                e.prototype.openValueGroup = function(e) {
                    if ((0, d.getProjectByRef)(e) == null) return null;
                    var t = this.groupsFor(e);
                    this.resolvePendingSeal(t, "open");
                    if (t.pending != null) {
                        if (t.pending.kind === "step") {
                            throw new l.Exception("A step undo group is open; parameter changes cannot start their own group");
                        }
                        this.closeValueGroup(e, t.pending.token);
                    }
                    var r = (0, a.nextToken)();
                    t.pending = {
                        token: r,
                        kind: "value",
                        changes: new n.ChangeSet(e),
                        startIndex: null,
                        tempBin: null,
                        renamed: false
                    };
                    return r;
                };
                e.prototype.renamePendingValueGroup = function(t, r) {
                    if (r.renamed) return;
                    this.noteBootstrap(t);
                    if (r.renameThrew && this.binCarriesOpenName(t, r.token) === true) {
                        r.renamed = true;
                        t.truncateRedoBranch();
                        return;
                    }
                    r.renamed = true;
                    var n = t.topApplied();
                    var o = (0, d.isActiveProject)(t.project) ? this.tryReadIndex(t.project) : null;
                    try {
                        t.stateBin.rename((0, u.openName)(r.token));
                    } catch (e) {
                        r.renameThrew = true;
                        var i = this.renameLanded(t, o);
                        var a = i.verdict;
                        if (a === "refused" && this.binCarriesOpenName(t, r.token) === true) a = "landed";
                        if (i.verdict === "landed" && i.indexAfter != null) r.landedIndex = i.indexAfter;
                        if (a !== "refused") {
                            r.renameBase = n;
                            r.renameMayHaveLanded = true;
                        }
                        if (a === "refused") {
                            r.renamed = false;
                        } else if (a !== "landed") {
                            if (this.binCarriesOpenName(t, r.token) === false) r.renamed = false;
                        }
                        if (r.renamed) t.truncateRedoBranch();
                        if (a === "landed") {
                            (0, f.reportDiagnostic)("A value group's open rename read back stale; the undo index shows it landed", {
                                token: r.token,
                                error: (0, f.describeError)(e)
                            });
                            return;
                        }
                        throw e;
                    }
                    t.truncateRedoBranch();
                };
                e.prototype.renameLanded = function(e, t) {
                    if (t == null || e.stateBin.lastRenameCreated) return {
                        verdict: "unknown",
                        indexAfter: null
                    };
                    var r = this.tryReadIndex(e.project);
                    if (r == null) return {
                        verdict: "unknown",
                        indexAfter: null
                    };
                    return {
                        verdict: r !== t ? "landed" : "refused",
                        indexAfter: r
                    };
                };
                e.prototype.binCarriesOpenName = function(e, t) {
                    try {
                        return e.stateBin.readRaw() === (0, u.openName)(t);
                    } catch (e) {
                        return null;
                    }
                };
                e.prototype.stepRenameLanded = function(e, t, r) {
                    if (this.renameLanded(e, r).verdict === "landed") return true;
                    return this.binCarriesOpenName(e, t) === true;
                };
                e.prototype.closeValueGroup = function(e, t) {
                    var r;
                    if (t == null) return;
                    var n = this.projects.find(e);
                    var o = (r = n === null || n === void 0 ? void 0 : n.pending) !== null && r !== void 0 ? r : null;
                    if (n == null || o == null || o.kind !== "value" || o.token !== t) return;
                    n.pending = null;
                    if (!o.renamed) {
                        this.fileUnrenamedValueGroup(n, o);
                        return;
                    }
                    this.fileRenamedValueGroup(n, o);
                };
                e.prototype.hasPendingValueGroup = function(e) {
                    var t, r;
                    var n = (r = (t = this.projects.find(e)) === null || t === void 0 ? void 0 : t.pending) !== null && r !== void 0 ? r : null;
                    return n != null && n.kind === "value";
                };
                e.prototype.holdsOpenValueGroup = function(e, t) {
                    var r;
                    if (t == null) return false;
                    var n = this.projects.find(e);
                    var o = (r = n === null || n === void 0 ? void 0 : n.pending) !== null && r !== void 0 ? r : null;
                    if (n == null || o == null || o.kind !== "value" || o.token !== t) return false;
                    if (!o.renamed) return true;
                    return this.groupPosition(n, t) === "rests";
                };
                e.prototype.recordChange = function(e, t, r, n, o) {
                    var i;
                    var a = this.projects.find(e);
                    var u = (i = a === null || a === void 0 ? void 0 : a.pending) !== null && i !== void 0 ? i : null;
                    if (a == null || u == null || u.kind !== "value" || u.changes == null) {
                        throw new l.Exception("A value undo group has not been started");
                    }
                    if (app.projects.numProjects > 1 && (0, c.getSequenceById)(this.openProject(e), t.sequenceID) == null) {
                        throw new l.Exception("Sequence ".concat(t.sequenceID, " does not belong to the undo project ").concat(e.id));
                    }
                    if (o.isNoOp(h(r, n))) return;
                    this.renamePendingValueGroup(a, u);
                    var s = u.changes.addChange(t.sequenceID, r.nodeId, n, o);
                    u.changes.applyChange(s, t, r);
                };
                e.prototype.runValueTransaction = function(t, e) {
                    var r = this;
                    var n, o;
                    if ((0, d.getProjectByRef)(t) == null) return s.resolve();
                    var i = (o = (n = this.projects.find(t)) === null || n === void 0 ? void 0 : n.pending) !== null && o !== void 0 ? o : null;
                    if (i != null && i.kind === "value" && this.holdsOpenValueGroup(t, i.token)) {
                        if (!i.renamed) this.catchUpBeforeRename(t);
                        return e();
                    }
                    if (i != null && i.kind === "value") this.closeValueGroup(t, i.token);
                    this.catchUpBeforeRename(t);
                    var a = this.openValueGroup(t);
                    if (a == null) return s.resolve();
                    var u;
                    try {
                        u = e();
                    } catch (e) {
                        this.closeValueGroup(t, a);
                        throw e;
                    }
                    return u.then(function() {
                        return r.closeValueGroup(t, a);
                    }, function(e) {
                        r.closeValueGroup(t, a);
                        throw e;
                    });
                };
                e.prototype.catchUpBeforeRename = function(e) {
                    try {
                        this.reconcile(e);
                    } catch (e) {
                        (0, f.reportDiagnostic)("Failed to reconcile the undo stack before a value transaction", {
                            error: (0, f.describeError)(e)
                        });
                    }
                };
                e.prototype.reconcile = function(e) {
                    var t = this;
                    var r = this.projects.find(e);
                    if (r == null) return {
                        kind: "none"
                    };
                    if (r.pending != null && r.pending.renamed) return {
                        kind: "none"
                    };
                    var n = false;
                    if (r.pendingSeal != null) {
                        if (!(0, d.isActiveProject)(e)) return {
                            kind: "none"
                        };
                        n = this.resolvePendingSeal(r, "reconcile");
                    }
                    var o = (0, d.isActiveProject)(e);
                    var i = r.reconcile(o ? this.stepperFor(e) : null, o ? function() {
                        return t.tryReadIndex(e);
                    } : null);
                    return i.kind === "none" && n ? {
                        kind: "moved"
                    } : i;
                };
                e.prototype.noteProjectChanged = function(e) {
                    this.changeCounter++;
                    this.changeSequence[(0, d.projectRefKey)(e)] = this.changeCounter;
                };
                e.prototype.closeProject = function(e) {
                    this.projects.remove(e);
                    delete this.changeSequence[(0, d.projectRefKey)(e)];
                };
                e.prototype.describeLastForeignPress = function() {
                    var e, t;
                    return (t = (e = this.lastForeignPress) === null || e === void 0 ? void 0 : e.path) !== null && t !== void 0 ? t : "";
                };
                e.prototype.describe = function(e) {
                    var t;
                    var r = this.projects.find(e);
                    var n = (t = this.changeSequence[(0, d.projectRefKey)(e)]) !== null && t !== void 0 ? t : 0;
                    return (r != null ? r.describe() : "untracked") + " changed=" + n;
                };
                e.prototype.undo = function(e, t) {
                    if (t === void 0) {
                        t = false;
                    }
                    return this.press(e, "undo", t);
                };
                e.prototype.redo = function(e, t) {
                    if (t === void 0) {
                        t = false;
                    }
                    return this.press(e, "redo", t);
                };
                e.prototype.press = function(e, t, r) {
                    this.lastForeignPress = null;
                    var n = this.pendingRetry;
                    this.pendingRetry = null;
                    var o = r && n != null && n.direction === t ? n : null;
                    if (o == null && n != null && (0, d.isSameProject)(n.original, e)) {
                        this.restoreProject(n.original);
                    }
                    try {
                        return this.pressOnce(e, t, r);
                    } finally {
                        if (o != null) this.restoreProject(o.original);
                    }
                };
                e.prototype.pressOnce = function(e, t, r) {
                    var n = this.groupsFor(e);
                    var o = this.reconcile(e);
                    if (o.kind === "moved") return "moved";
                    if (o.kind === "walked") {
                        if (o.direction === t) return "moved";
                        (0, f.reportDiagnostic)("A settling walk went the other way; performing the press the user asked for", {
                            project: e.id,
                            walked: o.direction,
                            pressed: t
                        });
                    }
                    var i = this.snapshotProjections(e);
                    var a = this.projectionOf(i, e);
                    if (t === "undo" && a === 0 && this.allProjectionsAtBottom(i)) return "nothing";
                    var u = (0, d.getQEProject)(this.openProject(e), true);
                    if (t === "undo") u.undo(); else u.redo();
                    var s = this.snapshotProjections(e);
                    var l = this.movedProjects(i, s);
                    for (var c = 0; c < l.length; c++) {
                        if ((0, d.isSameProject)(l[c], e)) return this.settleOwnStep(n, e);
                    }
                    if (l.length > 0) return this.settleForeignStep(l[0], e, t);
                    if (r) {
                        this.reportDeclined(t, e);
                        return "declined";
                    }
                    var p = this.snapshotsComparable(i, s) ? this.pickRetryCandidate(e, t, i) : null;
                    if (p != null && this.offerRetry(p, e, t)) return "retry";
                    if (t === "undo" && a === 0) return "nothing";
                    this.reportDeclined(t, e);
                    return "declined";
                };
                e.prototype.settleOwnStep = function(e, t) {
                    var r = this;
                    e.reconcile(this.stepperFor(t), function() {
                        return r.tryReadIndex(t);
                    });
                    return "moved";
                };
                e.prototype.settleForeignStep = function(e, t, r) {
                    this.lastForeignPress = e;
                    try {
                        if (this.activateRef(e)) {
                            this.reconcile(e);
                        } else {
                            (0, f.reportDiagnostic)("The project that owned the crossed " + r + " could not be activated; leaving its record alone", {
                                owner: e.id
                            });
                        }
                    } catch (e) {
                        (0, f.reportDiagnostic)("Could not settle a foreign " + r + " in another open project", {
                            error: (0, f.describeError)(e)
                        });
                    }
                    this.restoreProject(t);
                    return "moved";
                };
                e.prototype.offerRetry = function(e, t, r) {
                    try {
                        if (!this.activateRef(e)) {
                            (0, f.reportDiagnostic)("The likely owner of the topmost step closed before the press could be forwarded", {
                                candidate: e.id
                            });
                            return false;
                        }
                    } catch (e) {
                        this.restoreProject(t);
                        (0, f.reportDiagnostic)("Could not activate the likely owner of the topmost step", {
                            error: (0, f.describeError)(e)
                        });
                        return false;
                    }
                    this.pendingRetry = {
                        original: t,
                        direction: r
                    };
                    return true;
                };
                e.prototype.pickRetryCandidate = function(e, t, r) {
                    var n = this.otherProjectsByRecency(e);
                    for (var o = 0; o < n.length; o++) {
                        var i = this.projects.find(n[o]);
                        if (i != null && i.pending != null) continue;
                        if (t === "undo") {
                            var a = this.projectionOf(r, n[o]);
                            if (a == null || a === 0) continue;
                        }
                        return n[o];
                    }
                    return null;
                };
                e.prototype.otherProjectsByRecency = function(e) {
                    var t = [];
                    for (var r = 0; r < app.projects.numProjects; r++) {
                        var n = (0, d.projectRef)(app.projects[r]);
                        if (!(0, d.isSameProject)(n, e)) t.push(n);
                    }
                    var o = this.changeSequence;
                    t.sort(function(e, t) {
                        var r, n;
                        return ((r = o[(0, d.projectRefKey)(t)]) !== null && r !== void 0 ? r : 0) - ((n = o[(0, 
                        d.projectRefKey)(e)]) !== null && n !== void 0 ? n : 0);
                    });
                    return t;
                };
                e.prototype.snapshotProjections = function(e) {
                    var t = [];
                    for (var r = 0; r < app.projects.numProjects; r++) {
                        var n = app.projects[r];
                        t.push({
                            ref: (0, d.projectRef)(n),
                            appProject: n
                        });
                    }
                    var o = [];
                    for (var r = 0; r < t.length; r++) {
                        o.push({
                            ref: t[r].ref,
                            index: this.tryReadIndexOf(t[r].appProject)
                        });
                    }
                    this.restoreProject(e);
                    return o;
                };
                e.prototype.movedProjects = function(e, t) {
                    var r = [];
                    for (var n = 0; n < t.length; n++) {
                        var o = t[n].index;
                        if (o == null) continue;
                        var i = this.projectionOf(e, t[n].ref);
                        if (i == null || i === o) continue;
                        r.push(t[n].ref);
                    }
                    return r;
                };
                e.prototype.snapshotsComparable = function(e, t) {
                    for (var r = 0; r < e.length; r++) {
                        if (e[r].index == null) return false;
                    }
                    for (var r = 0; r < t.length; r++) {
                        if (t[r].index == null) return false;
                    }
                    if (e.length !== t.length) return false;
                    for (var r = 0; r < e.length; r++) {
                        if (this.projectionOf(t, e[r].ref) == null) return false;
                    }
                    return true;
                };
                e.prototype.projectionOf = function(e, t) {
                    for (var r = 0; r < e.length; r++) {
                        if ((0, d.isSameProject)(e[r].ref, t)) return e[r].index;
                    }
                    return null;
                };
                e.prototype.allProjectionsAtBottom = function(e) {
                    for (var t = 0; t < e.length; t++) {
                        if (e[t].index !== 0) return false;
                    }
                    return true;
                };
                e.prototype.reportDeclined = function(e, t) {
                    (0, f.reportDiagnostic)(e === "undo" ? "Premiere declined to undo" : "Premiere declined to redo", {
                        undoStackIndex: this.tryReadIndex(t)
                    });
                };
                e.prototype.restoreProject = function(e) {
                    try {
                        this.activateRef(e);
                    } catch (e) {
                        (0, f.reportDiagnostic)("Could not restore the active project after a press", {
                            error: (0, f.describeError)(e)
                        });
                    }
                };
                e.prototype.noteBootstrap = function(t) {
                    if (t.knowsBootstrap()) return;
                    var e;
                    try {
                        e = t.stateBin.presence();
                    } catch (e) {
                        (0, f.reportDiagnostic)("Could not read the undo state bin while recording a project's bootstrap", {
                            error: (0, f.describeError)(e)
                        });
                        t.setBootstrap(null);
                        return;
                    }
                    t.setBootstrap(e === "missing" ? this.tryReadIndex(t.project) : null);
                };
                e.prototype.activateRef = function(e) {
                    var t = (0, d.getProjectByRef)(e);
                    if (t == null) return false;
                    (0, d.activateProject)(t);
                    return true;
                };
                e.prototype.groupsFor = function(e) {
                    return this.projects.get(e, function() {
                        return new i.ProjectGroups(e, new a.StateBin(e));
                    });
                };
                e.prototype.recordStepGroup = function(e, t, r) {
                    var n = this.tryReadIndex(e.project);
                    var o = r != null && n != null ? Math.max(n - r, 1) : p;
                    e.record({
                        token: t,
                        kind: "step",
                        changes: null,
                        stepBudget: o,
                        abandoned: false
                    });
                };
                e.prototype.resolvePendingSeal = function(t, r) {
                    var n = t.pendingSeal;
                    if (n == null) return false;
                    if (t.stateBin.readRaw() !== (0, u.openName)(n.token)) {
                        t.pendingSeal = null;
                        this.recordAbandoned(t, n.token);
                        (0, f.reportDiagnostic)("Abandoned an undo group that was never sealed", {
                            token: n.token
                        });
                        return false;
                    }
                    try {
                        t.stateBin.rename((0, u.doneName)(n.token));
                    } catch (e) {
                        if (r === "reconcile") {
                            (0, f.reportDiagnostic)("Still could not seal an undo group", {
                                error: (0, f.describeError)(e)
                            });
                            return false;
                        }
                        t.pendingSeal = null;
                        this.recordAbandoned(t, n.token);
                        (0, f.reportDiagnostic)("Abandoned an undo group whose closing rename kept failing", {
                            error: (0, f.describeError)(e)
                        });
                        return false;
                    }
                    t.pendingSeal = null;
                    this.recordStepGroup(t, n.token, n.startIndex);
                    return true;
                };
                e.prototype.discardPending = function(e) {
                    var t = e.pending;
                    e.pending = null;
                    if (t == null) return;
                    this.removeTempBin(t);
                    if (t.kind === "value") {
                        if (!t.renamed) {
                            this.fileUnrenamedValueGroup(e, t);
                            return;
                        }
                        this.fileRenamedValueGroup(e, t);
                        return;
                    }
                    this.recordAbandoned(e, t.token);
                };
                e.prototype.fileRenamedValueGroup = function(e, t) {
                    var r = {
                        token: t.token,
                        kind: "value",
                        changes: t.changes,
                        stepBudget: 1,
                        abandoned: false
                    };
                    if (t.landedIndex != null && this.groupPosition(e, t.token) !== "rests" && this.landedRenameCrossed(e, t)) {
                        e.recordUndone(r);
                        return;
                    }
                    this.recordGivenUp(e, r);
                };
                e.prototype.landedRenameCrossed = function(e, t) {
                    if (t.landedIndex == null || !(0, d.isActiveProject)(e.project)) return false;
                    var r = this.tryReadIndex(e.project);
                    return r != null && r < t.landedIndex;
                };
                e.prototype.fileUnrenamedValueGroup = function(e, t) {
                    var r;
                    if (!t.renameThrew) return;
                    var n = this.binCarriesOpenName(e, t.token);
                    var o = t.renameMayHaveLanded === true;
                    if (n === true || n === null && o) {
                        this.recordGivenUp(e, {
                            token: t.token,
                            kind: "value",
                            changes: t.changes,
                            stepBudget: 1,
                            abandoned: false
                        });
                        return;
                    }
                    if (!o) return;
                    e.recordAbove({
                        token: t.token,
                        kind: "value",
                        changes: null,
                        stepBudget: 1,
                        abandoned: false
                    }, (r = t.renameBase) !== null && r !== void 0 ? r : null);
                };
                e.prototype.recordAbandoned = function(e, t) {
                    this.recordGivenUp(e, {
                        token: t,
                        kind: "step",
                        changes: null,
                        stepBudget: 0,
                        abandoned: true
                    });
                };
                e.prototype.recordGivenUp = function(e, t) {
                    if (this.restsOnGroup(e, t.token)) e.record(t); else e.recordUndone(t);
                };
                e.prototype.groupPosition = function(e, t) {
                    var r;
                    var n;
                    try {
                        r = e.stateBin.readRaw();
                        n = r != null ? "present" : e.stateBin.presence();
                    } catch (e) {
                        (0, f.reportDiagnostic)("Could not read the undo state bin while placing a group", {
                            token: t,
                            error: (0, f.describeError)(e)
                        });
                        return "unknown";
                    }
                    if (n === "ambiguous") {
                        (0, f.reportDiagnostic)("The undo state bin is ambiguous; the group's position is unknown", {
                            token: t
                        });
                        return "unknown";
                    }
                    if (r == null) {
                        (0, f.reportDiagnostic)("The undo state bin is gone; the cursor is below the group", {
                            token: t
                        });
                        return "elsewhere";
                    }
                    if ((0, u.parseStateName)(r) == null) {
                        (0, f.reportDiagnostic)("The undo state bin's name is not one AC recognises; the group's position is unknown", {
                            token: t,
                            name: r
                        });
                        return "unknown";
                    }
                    return r === (0, u.openName)(t) || r === (0, u.doneName)(t) ? "rests" : "elsewhere";
                };
                e.prototype.restsOnGroup = function(e, t) {
                    return this.groupPosition(e, t) !== "elsewhere";
                };
                e.prototype.removeTempBin = function(e) {
                    var t = e.tempBin;
                    e.tempBin = null;
                    if (t == null) return;
                    try {
                        t.deleteBin();
                    } catch (e) {
                        (0, f.reportDiagnostic)("Failed to remove the temporary undo bin", {
                            error: (0, f.describeError)(e)
                        });
                    }
                };
                e.prototype.stepperFor = function(e) {
                    var t = this;
                    var r = (0, d.getQEProject)(this.openProject(e), true);
                    return {
                        undo: function() {
                            return t.undoOnce(r);
                        },
                        redo: function() {
                            return t.redoOnce(r);
                        }
                    };
                };
                e.prototype.undoOnce = function(e) {
                    e.init();
                    var t = e.undoStackIndex();
                    if (t === 0) return false;
                    e.undo();
                    e.init();
                    return e.undoStackIndex() !== t;
                };
                e.prototype.redoOnce = function(e) {
                    e.init();
                    var t = e.undoStackIndex();
                    e.redo();
                    e.init();
                    return e.undoStackIndex() !== t;
                };
                e.prototype.readIndexOf = function(e) {
                    var t = (0, d.getQEProject)(e, true);
                    t.init();
                    return t.undoStackIndex();
                };
                e.prototype.tryReadIndexOf = function(e) {
                    try {
                        return this.readIndexOf(e);
                    } catch (e) {
                        (0, f.reportDiagnostic)("Could not read the undo stack index", {
                            error: (0, f.describeError)(e)
                        });
                        return null;
                    }
                };
                e.prototype.readIndex = function(e) {
                    return this.readIndexOf(this.openProject(e));
                };
                e.prototype.tryReadIndex = function(e) {
                    try {
                        return this.readIndex(e);
                    } catch (e) {
                        (0, f.reportDiagnostic)("Could not read the undo stack index", {
                            error: (0, f.describeError)(e)
                        });
                        return null;
                    }
                };
                e.prototype.checkCurrentProject = function(e) {
                    var t = app.project;
                    if (t == null || !(0, d.isSameProject)((0, d.projectRef)(t), e)) {
                        throw new l.Exception("The project has changed during undo group creation, aborting undo group.", {
                            idsMatch: t != null && t.documentID === e.id,
                            openProjectsSharingId: (0, d.getProjectRefsById)(e.id).length
                        });
                    }
                };
                e.prototype.openProject = function(e) {
                    var t = (0, d.getProjectByRef)(e);
                    if (t == null) throw new l.Exception("Undo project does not exist");
                    return t;
                };
                return e;
            }();
            t.SharedUndoStack = v;
        },
        3128: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.StateBin = t.nextToken = t.TEMP_BIN_PREFIX = void 0;
            var n = r(9008);
            var i = r(4666);
            var a = r(2883);
            var u = r(4016);
            t.TEMP_BIN_PREFIX = "SC_UNDO_TMP_";
            var o = 0;
            function s() {
                o++;
                return new Date().getTime() + "_" + o;
            }
            t.nextToken = s;
            var l = {
                acBins: i.AMBIGUOUS_AC_BINS_MESSAGE,
                stateBins: "The Studio Composer bin holds more than one SC_UNDO_STATE bin, and there is no way to tell which one is in use. Delete all but one of them (they are empty) to continue.",
                replaced: "The undo state bin was replaced while it was in use. Close and reopen the project to continue."
            };
            var c = function() {
                function e(e) {
                    this.nodeId = null;
                    this.lastRenameCreated = false;
                    this.project = e;
                }
                e.prototype.read = function() {
                    var e = this.locate();
                    if (e.kind !== "found") return null;
                    return (0, u.parseStateName)(e.bin.name);
                };
                e.prototype.readRaw = function() {
                    var e = this.locate();
                    if (e.kind !== "found") return null;
                    return e.bin.name;
                };
                e.prototype.presence = function() {
                    var e = this.locate().kind;
                    return e === "found" ? "present" : e;
                };
                e.prototype.rename = function(e) {
                    this.lastRenameCreated = false;
                    var t = this.locate();
                    this.lastRenameCreated = t.kind === "missing";
                    if (t.kind === "ambiguous") throw new n.Exception(l[t.reason]);
                    var r = t.kind === "found" ? t.bin : this.create();
                    r.renameBin(e);
                    if (r.name !== e) {
                        throw new n.Exception("Premiere refused to rename the undo state bin", {
                            wanted: e,
                            actual: r.name
                        });
                    }
                };
                e.prototype.locate = function() {
                    var e = (0, i.getProjectByRef)(this.project);
                    if (e == null) return {
                        kind: "missing"
                    };
                    var t = (0, i.findACBinDeep)(e.rootItem);
                    var r = t.kind === "found" ? t.bin : null;
                    if (this.nodeId != null && (r == null || !this.holdsOwnBin(r))) {
                        var n = t.kind === "ambiguous" ? t.candidates : (0, i.findAllACBins)(e.rootItem);
                        var o = this.binHolding(n);
                        if (o != null) return this.locateIn(o);
                    }
                    if (t.kind === "missing") return {
                        kind: "missing"
                    };
                    if (t.kind === "ambiguous") return {
                        kind: "ambiguous",
                        reason: "acBins"
                    };
                    return this.locateIn(t.bin);
                };
                e.prototype.binHolding = function(e) {
                    if (this.nodeId == null) return null;
                    for (var t = 0; t < e.length; t++) {
                        if (this.holdsOwnBin(e[t])) return e[t];
                    }
                    return null;
                };
                e.prototype.holdsOwnBin = function(e) {
                    var t = e.children;
                    for (var r = 0; r < t.numItems; r++) {
                        if (t[r].nodeId === this.nodeId) return true;
                    }
                    return false;
                };
                e.prototype.locateIn = function(e) {
                    var t = null;
                    var r = null;
                    var n = 0;
                    for (var o = 0; o < e.children.numItems; o++) {
                        var i = e.children[o];
                        if (i.type !== ProjectItemType.BIN) continue;
                        if (this.nodeId != null && i.nodeId === this.nodeId) r = i;
                        if ((0, u.isStateBinName)(i.name)) {
                            t = i;
                            n++;
                        }
                    }
                    if (r != null) {
                        if (n > 1 || t != null && t.nodeId !== r.nodeId) {
                            (0, a.reportDiagnostic)("More than one undo state bin is present beside the one in use", {
                                project: this.project.id,
                                stateBins: n
                            });
                        }
                        return {
                            kind: "found",
                            bin: r
                        };
                    }
                    if (n > 1) return {
                        kind: "ambiguous",
                        reason: "stateBins"
                    };
                    if (n === 1 && t != null) {
                        if (this.nodeId == null) {
                            this.nodeId = t.nodeId;
                            return {
                                kind: "found",
                                bin: t
                            };
                        }
                        (0, a.reportDiagnostic)("The undo state bin in use is gone and a different one carries the scheme", {
                            project: this.project.id,
                            found: t.name
                        });
                        return {
                            kind: "ambiguous",
                            reason: "replaced"
                        };
                    }
                    return {
                        kind: "missing"
                    };
                };
                e.prototype.create = function() {
                    var e = (0, i.getProjectByRef)(this.project);
                    if (e == null) throw new n.Exception("Undo state project does not exist");
                    var t = (0, i.getOrCreateACBin)(e).createBin(u.STATE_BIN_NAME);
                    this.nodeId = t.nodeId;
                    return t;
                };
                return e;
            }();
            t.StateBin = c;
        },
        4259: function(e, t, r) {
            "use strict";
            var o = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.ProjectValueRecorder = t.ValueRecorder = void 0;
            var n = r(3149);
            var i = function(e) {
                o(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                return t;
            }(n.History);
            t.ValueRecorder = i;
            var a = function(n) {
                o(e, n);
                function e(e, t) {
                    var r = n.call(this) || this;
                    r.stack = e;
                    r.project = t;
                    return r;
                }
                e.prototype.executeTransaction = function(e) {
                    return this.stack.runValueTransaction(this.project, e);
                };
                e.prototype.recordChange = function(e, t, r, n) {
                    this.stack.recordChange(this.project, e, t, r, n);
                };
                return e;
            }(i);
            t.ProjectValueRecorder = a;
        },
        5132: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.findFirstClip = t.isMHAdjustmentClip = t.scaleClipsToCanvas = t.scaleAdjustmentLayersToCanvas = t.setAudioClipSpeed = t.getClipSize = t.selectClips = t.selectClip = t.getLinkedAudioClip = void 0;
            var h = r(1413);
            var v = r(4530);
            var o = r(9008);
            var i = r(4425);
            function n(e) {
                var t = e.getLinkedItems();
                for (var r = 0; r < t.numItems; r++) {
                    var n = t[r];
                    if ((0, h.isClipType)(n, h.ClipType.Audio)) {
                        return n;
                    }
                }
                return null;
            }
            t.getLinkedAudioClip = n;
            function a(e, t) {
                var r = [];
                var n = t.getLinkedItems();
                if (n) {
                    for (var o = 0; o < n.numItems; o++) {
                        var i = n[o];
                        r.push(i);
                    }
                } else {
                    r.push(t);
                }
                e.setSelection(r);
            }
            t.selectClip = a;
            function u(e, t) {
                var r = [];
                for (var n = 0, o = t; n < o.length; n++) {
                    var i = o[n];
                    r.push((0, h.getClip)(e, i));
                }
                e.setSelection(r);
            }
            t.selectClips = u;
            function s(e) {
                try {
                    var t = e.getProjectItem();
                    if (t == null || t.clip == null) throw new o.Exception("QE clip has no project item");
                    return [ t.clip.videoFrameWidth, t.clip.videoFrameHeight ];
                } catch (e) {
                    return [ 3840, 2160 ];
                }
            }
            t.getClipSize = s;
            function l(e, t, r, n) {
                var o = (0, h.getQEClip)(e, t);
                o.setSpeed(r, "", n, false, false);
                if (r !== 1) {
                    o.setSpeed(r, "00;30;00;00", n, false, false);
                }
            }
            t.setAudioClipSpeed = l;
            function g(e, t) {
                var r = e[0] / t[0];
                var n = e[1] / t[1];
                var o = Math.min(r, n);
                var i = Math.max(r, n);
                return [ o, i ];
            }
            function c(e, t) {
                var r = e.components;
                for (var n = 0; n < r.numItems; n++) {
                    if (r[n].matchName !== "AE.ADBE Shape") continue;
                    r[n].properties[4].setValue(t * 100, true);
                    r[n].properties[5].setValue(t * 100, true);
                    return;
                }
                throw new o.Exception("No shape component found in clip");
            }
            function p(e) {
                var t = e.components;
                for (var r = 0; r < t.numItems; r++) {
                    if (t[r].matchName !== "AE.ADBE Motion") continue;
                    return t[r].properties[1];
                }
                throw new o.Exception("No motion component found in clip");
            }
            function y(e) {
                var t = p(e);
                return t.getValue() / 100;
            }
            function m(e, t) {
                var r = p(e);
                r.setValue(t * 100, true);
            }
            var f = [ 1920, 1080 ];
            function d(e, t) {
                var r = (0, v.getSequenceFrameSize)(e);
                for (var n = 0, o = t; n < o.length; n++) {
                    var i = o[n];
                    var a = void 0;
                    try {
                        a = (0, h.getClip)(e, i);
                    } catch (e) {
                        continue;
                    }
                    if (!x(a)) continue;
                    var u = g(r, f), s = u[0], l = u[1];
                    try {
                        c(a, l);
                    } catch (e) {
                        m(a, l / s);
                    }
                }
            }
            t.scaleAdjustmentLayersToCanvas = d;
            function P(e, t, r) {
                var n = (0, v.getSequenceFrameSize)(e);
                var p = g(n, r), f = p[0], d = p[1];
                var sameAspect = Math.abs((d / f) - 1) < 0.0001;
                for (var o = 0, i = t; o < i.length; o++) {
                    var a = i[o];
                    var u = (0, h.getClip)(e, a);
                    var l = C(u);
                    var c = y(u);
                    if (!l.fillFrame && !l.fitToFrame && sameAspect && Math.abs(c - 1) < 0.0001) {
                        continue;
                    }
                    var s = (0, h.getQEClip)(e, a);
                    if (s.scaleToFrameSize) {
                        m(u, d / f);
                    } else if (l.fillFrame) {
                        m(u, d * c);
                    } else if (l.fitToFrame) {
                        m(u, f * c);
                    }
                }
            }
            t.scaleClipsToCanvas = P;
            function C(e) {
                var t = (0, i.parseClipLabels)(e.name), r = t[0], n = t[1];
                if (n !== e.name) e.name = n;
                return r;
            }
            var T = /mister horse adjustment/i;
            function x(e) {
                var t;
                if (!e.isMGT()) return false;
                for (var r = 0; r < e.components.length; r++) {
                    var n = e.components[r];
                    if (n.matchName === "AE.ADBE Text" && ((t = n.instanceName) === null || t === void 0 ? void 0 : t.match(T))) {
                        return true;
                    }
                }
                return false;
            }
            t.isMHAdjustmentClip = x;
            function I(e, t) {
                for (var r = 0, n = e; r < n.length; r++) {
                    var o = n[r];
                    if (o.type === t) {
                        return o;
                    }
                }
                return null;
            }
            t.findFirstClip = I;
        },
        9923: function(e, i) {
            "use strict";
            i.__esModule = true;
            i.getFrameCount = i.mogrtFrameRate = i.sequenceSourceFrameRate = i.frameRate2997 = i.FrameRate = void 0;
            var t = function() {
                function n(e, t) {
                    this.numerator = e;
                    this.denominator = t;
                }
                n.fromTimebase = function(e) {
                    var t = new Time();
                    t.ticks = String(e);
                    var r = 1 / t.seconds;
                    return n.fromNumber(r);
                };
                n.fromNumber = function(e) {
                    var t = Math.round(e);
                    if (e > 0 && e === t) {
                        return new n(t, 1);
                    } else if (e < t && (t == 24 || t == 30 || t == 60)) {
                        return new n(t * 1e3, 1001);
                    } else {
                        var r = 1e3;
                        return new n(Math.round(e * r), r);
                    }
                };
                n.prototype.getFraction = function() {
                    return [ this.numerator, this.denominator ];
                };
                n.prototype.getFramesPerSecond = function() {
                    return this.numerator / this.denominator;
                };
                n.prototype.isEqual = function(e) {
                    return this.numerator === e.numerator && this.denominator === e.denominator;
                };
                return n;
            }();
            i.FrameRate = t;
            var a = new t(24e3, 1001);
            var u = new t(24, 1);
            var s = new t(25, 1);
            var l = new t(30, 1);
            var c = new t(50, 1);
            i.frameRate2997 = new t(3e4, 1001);
            i.sequenceSourceFrameRate = i.frameRate2997;
            i.mogrtFrameRate = i.frameRate2997;
            function r(e, t, r) {
                if (t.isEqual(i.frameRate2997) || t.isEqual(l)) {
                    var n = t.getFramesPerSecond();
                    if (r.isEqual(u) || r.isEqual(a)) {
                        return Math.round(e * n * .7986062718 + .02787456446);
                    } else if (r.isEqual(s) || r.isEqual(c)) {
                        var o = Math.round(e * n * .8329268293 + .09756097561);
                        if (r.isEqual(c)) o *= 2;
                        return o;
                    }
                }
                return Math.round(e * r.getFramesPerSecond());
            }
            i.getFrameCount = r;
        },
        3575: function(e, t, r) {
            "use strict";
            var i = r(8708);
            var l = this && this.__spreadArray || function(e, t, r) {
                if (r || arguments.length === 2) for (var n = 0, o = t.length, i; n < o; n++) {
                    if (i || !(n in t)) {
                        if (!i) i = Array.prototype.slice.call(t, 0, n);
                        i[n] = t[n];
                    }
                }
                return e.concat(i || Array.prototype.slice.call(t));
            };
            t.__esModule = true;
            t.isTextProperty = t.traverseControlTree = t.copyClipProperties = t.captureClipProperties = t.setMogrtBlendingMode = t.addBrandName = t.fixClipOutPoint = t.ensureCorrectMogrtScale = t.getMetaPropertyValue = t.getAeGraphicMediaPath = t.importMgtOrThrow = void 0;
            var s = r(4559);
            var a = r(7750);
            var n = r(8234);
            var c = r(3285);
            var u = r(9008);
            function o(e, t, r, n, o) {
                var i;
                try {
                    i = e.importMGT(t, r, n, o);
                } catch (e) {
                    throw new u.Exception("Failed to import the mogrt", {
                        exception: e instanceof Error && e.description || String(e)
                    });
                }
                if (i == null) throw new u.Exception("Failed to import the mogrt");
                if (i.nodeId === "00000000" && i.projectItem == null) {
                    throw new u.Exception("Failed to import the mogrt");
                }
                return i;
            }
            t.importMgtOrThrow = o;
            function p(e) {
                var t = e.projectItem;
                if (t == null) return null;
                var r = t.getMediaPath();
                return /\.aegraphic$/.test(r) ? r : null;
            }
            t.getAeGraphicMediaPath = p;
            function f(e) {
                for (var t = 0; t < e.properties.length; t++) {
                    var r = e.properties[t];
                    if (r.displayName === "mhpc-meta") {
                        var n = r.getValue();
                        var o = (0, a.atob)(n);
                        return i.parse(o);
                    }
                }
                return {};
            }
            t.getMetaPropertyValue = f;
            function d(e, t) {
                for (var r = 0; r < e.components.numItems; r++) {
                    var n = e.components[r];
                    if (n.matchName === t) return n;
                }
                return null;
            }
            function h(e) {
                if (!e.isMGT() || e.getMGTComponent() == null) return;
                var t = d(e, "AE.ADBE Motion");
                if (t == null) return;
                var r = 1;
                var n = t.properties[r];
                if (n.getValue() != 100) {
                    n.setValue(100);
                }
            }
            t.ensureCorrectMogrtScale = h;
            function v(e, t) {
                if ((t === null || t === void 0 ? void 0 : t.maxDur) != null) {
                    e.outPoint = (0, n.createTimeValue)(t.maxDur);
                }
            }
            t.fixClipOutPoint = v;
            function g(e) {}
            t.addBrandName = g;
            function y(e, t) {
                var r = d(e, "AE.ADBE Opacity");
                if (r == null) return;
                if ((t === null || t === void 0 ? void 0 : t.blendMode) != null) {
                    r.properties[1].setValue(t.blendMode);
                }
            }
            t.setMogrtBlendingMode = y;
            function m(e, t) {
                var r = e.getMGTComponent();
                var n = {};
                C(t, function(e, t) {
                    if (E(e)) return;
                    n[t] = x(r, e);
                });
                return n;
            }
            t.captureClipProperties = m;
            function P(e, t, n, o) {
                var i = e.getMGTComponent();
                C(t, function(e, t) {
                    if (E(e)) return;
                    var r = n[t];
                    if (r === undefined) return;
                    I(i, e, o, r);
                });
            }
            t.copyClipProperties = P;
            function C(e, a) {
                function u(e, t) {
                    if (e.control.type === s.ControlType.Group) {
                        var r = "".concat(t, "/").concat(e.control.name);
                        for (var n = 0, o = e.children; n < o.length; n++) {
                            var i = o[n];
                            u(i, r);
                        }
                    } else {
                        var r = "".concat(t, "/").concat(e.control.name, ":").concat(e.control.type);
                        a(e, r);
                    }
                }
                for (var t = 0, r = e; t < r.length; t++) {
                    var n = r[t];
                    u(n, "root");
                }
            }
            t.traverseControlTree = C;
            function T(e) {
                return e.control.type === s.ControlType.Text;
            }
            t.isTextProperty = T;
            function x(e, t) {
                var r = e.properties[t.originalIndex];
                if (k(t)) {
                    return r.getColorValue();
                } else {
                    return r.getValue();
                }
            }
            function I(e, t, r, n) {
                var o = e.properties[t.originalIndex];
                if (S(t)) {
                    if (r.keepTransform) {
                        o.setValue(n, true);
                    }
                } else if (T(t)) {
                    var i = (0, c.parseTextValue)(n);
                    var a = (0, c.parseTextValue)(o.getValue());
                    if (r.keepTextProperties) {
                        a = (0, c.setEditText)(i, (0, c.getEditText)(a));
                    }
                    if (r.keepTexts) {
                        a = (0, c.setEditText)(a, (0, c.getEditText)(i));
                    }
                    var u = (0, c.serializeTextValue)(a);
                    if (u !== o.getValue()) {
                        o.setValue(u, true);
                    }
                } else if (k(t)) {
                    var s = n;
                    if (r.keepOtherProperties) {
                        o.setColorValue.apply(o, l(l([], s, false), [ true ], false));
                    }
                } else if (j(t)) {
                    if (r.keepOtherProperties) {
                        o.setValue(n, true);
                    }
                }
            }
            var w = [ "Position", "Rotation", "Scale", "Skew", "Opacity" ];
            function S(e) {
                var t = e.control, r = e.parent;
                if (r == null || r.control.name === "Transform") {
                    var n = t.name.toLowerCase();
                    for (var o = 0, i = w; o < i.length; o++) {
                        var a = i[o];
                        if (n === a.toLowerCase()) return true;
                    }
                }
                return false;
            }
            function k(e) {
                return e.control.type === s.ControlType.Color;
            }
            var b = [ s.ControlType.Checkbox, s.ControlType.Slider, s.ControlType.Angle, s.ControlType.Color, s.ControlType.Point2D, s.ControlType.Point2DExt, s.ControlType.Dropdown ];
            function j(e) {
                var t = e.control;
                for (var r = 0, n = b; r < n.length; r++) {
                    var o = n[r];
                    if (t.type === o) return true;
                }
                return false;
            }
            function E(e) {
                var t = e.control;
                return t.type === s.ControlType.Slider && t.name === "Duration";
            }
        },
        3745: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.settleSync = void 0;
            function r(e) {
                var t = null;
                e.then(function(e) {
                    t = {
                        success: true,
                        value: e
                    };
                }, function(e) {
                    t = {
                        success: false,
                        error: e
                    };
                });
                if (t != null) {
                    var r = t;
                    if (r.success) {
                        return r.value;
                    } else {
                        throw r.error;
                    }
                } else {
                    throw new Error("Promise was not settled synchronously");
                }
            }
            t.settleSync = r;
        },
        7811: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.isPropertyColorValue = t.setPropertyColorValue = t.getPropertyColorValue = void 0;
            function r(e) {
                if (!a(e)) return null;
                var t = e.getColorValue(), r = t[1], n = t[2], o = t[3];
                return [ i(r), i(n), i(o) ];
            }
            t.getPropertyColorValue = r;
            function n(e, t) {
                e.setColorValue(1, o(t[0]), o(t[1]), o(t[2]), true);
            }
            t.setPropertyColorValue = n;
            function i(e) {
                return e / 255;
            }
            function o(e) {
                return Math.round(e * 255);
            }
            function a(e) {
                var t = e.getValue();
                if (typeof t !== "number") return false;
                try {
                    e.getColorValue();
                } catch (e) {
                    return false;
                }
                return true;
            }
            t.isPropertyColorValue = a;
        },
        4155: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.razorSequenceTrack = t.addSequenceTracks = t.getSequenceByProjectItem = t.getTrackEmptySpace = t.isTrackFree = t.getFreeTracks = void 0;
            var l = r(4530);
            var u = r(962);
            var c = r(9008);
            function n(e, t, r, n, o, i) {
                if (i === void 0) {
                    i = false;
                }
                if (!n && !o) return [ -1, -1 ];
                var a = e.videoTracks;
                var u = e.audioTracks;
                var s = Math.max(a.numTracks, u.numTracks);
                var l = {};
                var c = {};
                function vFree(idx) {
                    if (idx >= a.numTracks) return true;
                    if (l[idx] === void 0) l[idx] = T(a[idx], t, t + r);
                    return l[idx];
                }
                function aFree(idx) {
                    if (idx >= u.numTracks) return true;
                    if (c[idx] === void 0) c[idx] = T(u[idx], t, t + r);
                    return c[idx];
                }
                var f;
                var d;
                if (i) {
                    f = a.numTracks;
                    d = u.numTracks;
                    if (n) {
                        for (var h = 0; h < s; h++) {
                            var v = true;
                            for (var p = 0; p < n; p++) {
                                if (!vFree(h + p)) {
                                    v = false;
                                    break;
                                }
                            }
                            if (v) {
                                f = h;
                                break;
                            }
                        }
                    }
                    if (o) {
                        for (var h = 0; h < s; h++) {
                            var v = true;
                            for (var p = 0; p < o; p++) {
                                if (!aFree(h + p)) {
                                    v = false;
                                    break;
                                }
                            }
                            if (v) {
                                d = h;
                                break;
                            }
                        }
                    }
                } else {
                    f = s;
                    d = s;
                    for (var h = 0; h < s; h++) {
                        var v = true;
                        for (var p = 0; p < n; p++) {
                            if (!vFree(h + p)) {
                                v = false;
                                break;
                            }
                        }
                        if (!v) continue;
                        for (var p = 0; p < o; p++) {
                            if (!aFree(h + p)) {
                                v = false;
                                break;
                            }
                        }
                        if (!v) continue;
                        f = h;
                        d = h;
                        break;
                    }
                }
                var g = n > 0 && f + n > a.numTracks;
                var y = o > 0 && d + o > u.numTracks;
                if (g || y) {
                    var m = g ? Math.max(0, f + n - a.numTracks) : 0;
                    var P = y ? Math.max(0, d + o - u.numTracks) : 0;
                    x(e, {
                        videoTracks: m,
                        audioTracks: P
                    });
                }
                return [ n ? f : -1, o ? d : -1 ];
            }
            t.getFreeTracks = n;
            function C(e, t) {
                var r = Array(e);
                for (var n = 0; n < e; n++) r[n] = t;
                return r;
            }
            function T(e, t, r) {
                try {
                    if (e && typeof e.isLocked === "function" && e.isLocked()) return false;
                } catch (eL) {}
                var clips = e && e.clips;
                var len = clips ? clips.numItems : 0;
                if (len <= 0) return true;
                var lo = 0, hi = len - 1, ans = -1;
                while (lo <= hi) {
                    var mid = (lo + hi) >> 1;
                    if (clips[mid].start.seconds < r) {
                        ans = mid;
                        lo = mid + 1;
                    } else {
                        hi = mid - 1;
                    }
                }
                if (ans >= 0 && t < clips[ans].end.seconds) {
                    return false;
                }
                return true;
            }
            t.isTrackFree = T;
            function o(e, t) {
                for (var r = 0; r < e.clips.numItems; r++) {
                    var n = e.clips[r];
                    if (n.start.seconds <= t && t < n.end.seconds) {
                        return 0;
                    }
                    if (n.start.seconds > t) {
                        return n.start.seconds - t;
                    }
                }
                return Infinity;
            }
            t.getTrackEmptySpace = o;
            function i(e, t) {
                for (var r = 0; r < e.sequences.numSequences; r++) {
                    var n = e.sequences[r];
                    if (n.projectItem.treePath === t.treePath) return n;
                }
                return null;
            }
            t.getSequenceByProjectItem = i;
            function x(e, t) {
                var r = t.videoTracks, n = r === void 0 ? 0 : r, o = t.audioTracks, i = o === void 0 ? 0 : o;
                if (n === 0 && i === 0) return [ 0, 0 ];
                var a = e.videoTracks.numTracks;
                var u = e.audioTracks.numTracks;
                var s = 1;
                (0, l.getQESequence)(e).addTracks(n, a, i, s, u, 0, 0);
                if (e.videoTracks.numTracks < a + n || e.audioTracks.numTracks < u + i) {
                    throw new c.UserError("Couldn't add new tracks to the sequence. Please add tracks manually and try again.");
                }
                return [ a, u ];
            }
            t.addSequenceTracks = x;
            function a(e, t, r, n) {
                var o = (0, l.getQESequence)(e);
                var i = (0, u.getQETrack)(e, t, r);
                var a = e.getPlayerPosition();
                e.setPlayerPosition(n.ticks);
                i.razor(o.CTI.timecode);
                e.setPlayerPosition(a.ticks);
            }
            t.razorSequenceTrack = a;
        },
        5194: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.SequenceSnapshot = void 0;
            var o = r(9008);
            var i = r(1413);
            var n = function() {
                function n(e) {
                    this.sequenceId = e;
                    this.clips = {};
                }
                n.create = function(e) {
                    var t = new n(e.sequenceID);
                    for (var r = 0; r < e.videoTracks.numTracks; r++) {
                        t.addTrack(e.videoTracks[r], r);
                    }
                    for (var r = 0; r < e.audioTracks.numTracks; r++) {
                        t.addTrack(e.audioTracks[r], r);
                    }
                    return t;
                };
                n.prototype.getAddedClips = function(e) {
                    if (this.sequenceId !== e.sequenceId) throw new o.Exception("Snapshot is not for this sequence");
                    var t = new n(this.sequenceId);
                    for (var r in this.clips) {
                        if (e.clips[r]) continue;
                        t.clips[r] = this.clips[r];
                    }
                    return t;
                };
                n.prototype.getFirstClip = function(e) {
                    for (var t in this.clips) {
                        var r = this.clips[t];
                        if (e && r.location.type !== e) continue;
                        return r;
                    }
                    return null;
                };
                n.prototype.getClipLocations = function(e) {
                    var t = [];
                    for (var r in this.clips) {
                        var n = this.clips[r];
                        if (e && n.location.type !== e) continue;
                        t.push(n.location);
                    }
                    return t;
                };
                n.prototype.addTrack = function(e, t) {
                    for (var r = 0; r < e.clips.numItems; r++) {
                        var n = e.clips[r];
                        this.addClip(n, t, r);
                    }
                };
                n.prototype.addClip = function(e, t, r) {
                    this.clips[e.nodeId] = a(e, t, r);
                };
                return n;
            }();
            t.SequenceSnapshot = n;
            function a(e, t, r) {
                var n = (0, i.getClipType)(e);
                return {
                    id: e.nodeId,
                    location: {
                        trackIndex: t,
                        clipIndex: r,
                        type: n
                    }
                };
            }
        },
        3285: function(e, t, r) {
            "use strict";
            var n = r(8708);
            var o = this && this.__assign || function() {
                o = Object.assign || function(e) {
                    for (var t, r = 1, n = arguments.length; r < n; r++) {
                        t = arguments[r];
                        for (var o in t) if (Object.prototype.hasOwnProperty.call(t, o)) e[o] = t[o];
                    }
                    return e;
                };
                return o.apply(this, arguments);
            };
            t.__esModule = true;
            t.setFontFauxVariant = t.getFontFauxVariant = t.setFontFauxItalic = t.isFontFauxItalic = t.setFontFauxBold = t.isFontFauxBold = t.isStyleEditable = t.isFontFamilyEditable = t.setFontFamily = t.getFontFamily = t.isFontSizeEditable = t.setFontSize = t.getFontSize = t.setEditText = t.getEditText = t.serializeTextValue = t.parseTextValue = t.FontVariant = void 0;
            var i = r(9008);
            var a;
            (function(e) {
                e["normal"] = "normal";
                e["allCaps"] = "all_caps";
                e["smallCaps"] = "small_caps";
            })(a || (t.FontVariant = a = {}));
            function u(e) {
                var t = n.parse(e);
                if (typeof t !== "object" || t === null) {
                    throw new i.Exception("Invalid text value JSON");
                }
                return t;
            }
            t.parseTextValue = u;
            function s(e) {
                return n.stringify(e);
            }
            t.serializeTextValue = s;
            function l(e) {
                return e.textEditValue;
            }
            t.getEditText = l;
            function c(e, t) {
                if (w(e)) {
                    return o(o({}, e), {
                        textEditValue: t
                    });
                } else {
                    return o(o({}, e), {
                        textEditValue: t,
                        fontTextRunLength: [ t.length ]
                    });
                }
            }
            t.setEditText = c;
            function p(e) {
                if (w(e)) {
                    return e.fonteditinfo.fontSizeEditValue;
                } else {
                    return e.fontSizeEditValue[0];
                }
            }
            t.getFontSize = p;
            function f(e, t) {
                if (w(e)) {
                    return o(o({}, e), {
                        fonteditinfo: o(o({}, e.fonteditinfo), {
                            fontSizeEditValue: t
                        })
                    });
                } else {
                    return o(o({}, e), {
                        fontSizeEditValue: [ t ]
                    });
                }
            }
            t.setFontSize = f;
            function d(e) {
                if (w(e)) {
                    return e.fonteditinfo.capPropFontSizeEdit;
                } else {
                    return e.capPropFontSizeEdit;
                }
            }
            t.isFontSizeEditable = d;
            function h(e) {
                if (w(e)) {
                    return e.fonteditinfo.fontEditValue;
                } else {
                    return e.fontEditValue[0];
                }
            }
            t.getFontFamily = h;
            function v(e, t) {
                if (w(e)) {
                    return o(o({}, e), {
                        fonteditinfo: o(o({}, e.fonteditinfo), {
                            fontEditValue: t
                        })
                    });
                } else {
                    return o(o({}, e), {
                        fontEditValue: [ t ]
                    });
                }
            }
            t.setFontFamily = v;
            function g(e) {
                if (w(e)) {
                    return e.fonteditinfo.capPropFontEdit;
                } else {
                    return e.capPropFontEdit;
                }
            }
            t.isFontFamilyEditable = g;
            function y(e) {
                if (w(e)) {
                    return e.fonteditinfo.capPropFontFauxStyleEdit;
                } else {
                    return e.capPropFontFauxStyleEdit;
                }
            }
            t.isStyleEditable = y;
            function m(e) {
                if (w(e)) {
                    return e.fonteditinfo.fontFSBoldValue;
                } else {
                    return e.fontFSBoldValue[0];
                }
            }
            t.isFontFauxBold = m;
            function P(e, t) {
                if (w(e)) {
                    return o(o({}, e), {
                        fonteditinfo: o(o({}, e.fonteditinfo), {
                            fontFSBoldValue: t
                        })
                    });
                } else {
                    return o(o({}, e), {
                        fontFSBoldValue: [ t ]
                    });
                }
            }
            t.setFontFauxBold = P;
            function C(e) {
                if (w(e)) {
                    return e.fonteditinfo.fontFSItalicValue;
                } else {
                    return e.fontFSItalicValue[0];
                }
            }
            t.isFontFauxItalic = C;
            function T(e, t) {
                if (w(e)) {
                    return o(o({}, e), {
                        fonteditinfo: o(o({}, e.fonteditinfo), {
                            fontFSItalicValue: t
                        })
                    });
                } else {
                    return o(o({}, e), {
                        fontFSItalicValue: [ t ]
                    });
                }
            }
            t.setFontFauxItalic = T;
            function x(e) {
                if (w(e)) {
                    if (e.fonteditinfo.fontFSAllCapsValue) {
                        return a.allCaps;
                    } else if (e.fonteditinfo.fontFSSmallCapsValue) {
                        return a.smallCaps;
                    } else {
                        return a.normal;
                    }
                } else {
                    if (e.fontFSAllCapsValue[0]) {
                        return a.allCaps;
                    } else if (e.fontFSSmallCapsValue[0]) {
                        return a.smallCaps;
                    } else {
                        return a.normal;
                    }
                }
            }
            t.getFontFauxVariant = x;
            function I(e, t) {
                if (w(e)) {
                    if (t === a.allCaps) {
                        return o(o({}, e), {
                            fonteditinfo: o(o({}, e.fonteditinfo), {
                                fontFSAllCapsValue: true,
                                fontFSSmallCapsValue: false
                            })
                        });
                    } else if (t === a.smallCaps) {
                        return o(o({}, e), {
                            fonteditinfo: o(o({}, e.fonteditinfo), {
                                fontFSSmallCapsValue: true,
                                fontFSAllCapsValue: false
                            })
                        });
                    } else {
                        return o(o({}, e), {
                            fonteditinfo: o(o({}, e.fonteditinfo), {
                                fontFSAllCapsValue: false,
                                fontFSSmallCapsValue: false
                            })
                        });
                    }
                } else {
                    if (t === a.allCaps) {
                        return o(o({}, e), {
                            fontFSAllCapsValue: [ true ],
                            fontFSSmallCapsValue: [ false ]
                        });
                    } else if (t === a.smallCaps) {
                        return o(o({}, e), {
                            fontFSSmallCapsValue: [ true ],
                            fontFSAllCapsValue: [ false ]
                        });
                    } else {
                        return o(o({}, e), {
                            fontFSAllCapsValue: [ false ],
                            fontFSSmallCapsValue: [ false ]
                        });
                    }
                }
            }
            t.setFontFauxVariant = I;
            function w(e) {
                return "fonteditinfo" in e;
            }
        },
        633: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.createTimer = void 0;
            var n = 0;
            function r(e, t) {
                var r = false;
                app.setTimeout(function() {
                    if (r) return;
                    e();
                }, t);
                return {
                    id: n++,
                    cancel: function() {
                        r = true;
                    }
                };
            }
            t.createTimer = r;
        },
        1413: function(e, t, r) {
            "use strict";
            var u = this && this.__assign || function() {
                u = Object.assign || function(e) {
                    for (var t, r = 1, n = arguments.length; r < n; r++) {
                        t = arguments[r];
                        for (var o in t) if (Object.prototype.hasOwnProperty.call(t, o)) e[o] = t[o];
                    }
                    return e;
                };
                return u.apply(this, arguments);
            };
            var a = this && this.__spreadArray || function(e, t, r) {
                if (r || arguments.length === 2) for (var n = 0, o = t.length, i; n < o; n++) {
                    if (i || !(n in t)) {
                        if (!i) i = Array.prototype.slice.call(t, 0, n);
                        i[n] = t[n];
                    }
                }
                return e.concat(i || Array.prototype.slice.call(t));
            };
            t.__esModule = true;
            t.splitClipLocation = t.findClipLocationAtTime = t.findClipIndexAtTime = t.removeClips = t.ClipType = t.getClipLocation = t.isClipType = t.getClipType = t.sortClipLocations = t.getSelectedClips = t.getQEClip = t.getClip = void 0;
            var v = r(5897);
            var s = r(962);
            var l = r(9008);
            var c = r(4425);
            t.ClipType = c.ClipType;
            function p(e, t) {
                var r = t.type === c.ClipType.Audio ? e.audioTracks : e.videoTracks;
                if (t.trackIndex >= r.numTracks) throw new l.Exception("Invalid track index");
                var n = r[t.trackIndex];
                if (t.clipIndex >= n.clips.numItems) throw new l.Exception("Invalid clip index");
                return n.clips[t.clipIndex];
            }
            t.getClip = p;
            function n(e, t) {
                var r = (0, s.getQETrack)(e, t.type, t.trackIndex);
                var domStartTicks = null;
                try {
                    var domClip = p(e, t);
                    if (domClip && domClip.start && domClip.start.ticks !== undefined) {
                        domStartTicks = String(domClip.start.ticks);
                    }
                } catch (eDom) {}
                if (domStartTicks !== null && t.clipIndex >= 0 && t.clipIndex < r.numItems) {
                    var domStartNum = Number(domStartTicks);
                    for (var q = t.clipIndex; q < r.numItems; q++) {
                        var qi = r.getItemAt(q);
                        if (!qi || qi.type === "Empty") continue;
                        if (qi.start && qi.start.ticks !== undefined) {
                            var qTicks = String(qi.start.ticks);
                            if (qTicks === domStartTicks) return qi;
                            if (!isNaN(domStartNum) && Number(qTicks) > domStartNum) break;
                        }
                    }
                }
                var n = 0;
                for (var o = 0; o < r.numItems; o++) {
                    var i = r.getItemAt(o);
                    if (i.type === "Empty") continue;
                    if (t.clipIndex === n) {
                        return i;
                    }
                    n++;
                }
                throw new l.Exception("QE clip not found");
            }
            t.getQEClip = n;
            function o(e, t) {
                var r = e.getSelection();
                var n = new v.Set();
                for (var o = 0, i = r; o < i.length; o++) {
                    var a = i[o];
                    n.add(a.nodeId);
                }
                var u = [];
                var s = [ e.videoTracks, e.audioTracks ];
                for (var l = 0, c = s; l < c.length; l++) {
                    var p = c[l];
                    for (var f = 0; f < p.numTracks; f++) {
                        var d = p[f];
                        for (var h = 0; h < d.clips.numItems; h++) {
                            var a = d.clips[h];
                            if (t != null && !y(a, t)) continue;
                            if (n.has(a.nodeId)) {
                                u.push({
                                    trackIndex: f,
                                    clipIndex: h,
                                    type: g(a)
                                });
                            }
                        }
                    }
                }
                return u;
            }
            t.getSelectedClips = o;
            function f(e) {
                e.sort(function(e, t) {
                    if (e.trackIndex === t.trackIndex) {
                        return e.clipIndex - t.clipIndex;
                    } else {
                        return e.trackIndex - t.trackIndex;
                    }
                });
            }
            t.sortClipLocations = f;
            function g(e) {
                if (e.mediaType === "Audio") {
                    return c.ClipType.Audio;
                } else {
                    return c.ClipType.Video;
                }
            }
            t.getClipType = g;
            function y(e, t) {
                return g(e) === t;
            }
            t.isClipType = y;
            function i(e, t) {
                var r = y(e, c.ClipType.Audio) ? t.audioTracks : t.videoTracks;
                var targetNode = e && e.nodeId ? String(e.nodeId) : "";
                var clipType = g(e);
                if (e && e.start && e.start.ticks !== undefined) {
                    for (var n = 0; n < r.numTracks; n++) {
                        var o = r[n];
                        if (!o || !o.clips || o.clips.numItems <= 0) continue;
                        var idx = h(o, e.start);
                        if (idx !== null && idx >= 0 && idx < o.clips.numItems) {
                            var hit = o.clips[idx];
                            if (hit && (hit === e || (targetNode && String(hit.nodeId || "") === targetNode))) {
                                return {
                                    trackIndex: n,
                                    clipIndex: idx,
                                    type: clipType
                                };
                            }
                        }
                    }
                }
                for (var n2 = 0; n2 < r.numTracks; n2++) {
                    var o2 = r[n2];
                    for (var k = 0; k < o2.clips.numItems; k++) {
                        var a = o2.clips[k];
                        if (a.nodeId === e.nodeId) {
                            return {
                                trackIndex: n2,
                                clipIndex: k,
                                type: clipType
                            };
                        }
                    }
                }
                throw new l.Exception("Clip not found in sequence");
            }
            t.getClipLocation = i;
            function d(e, t) {
                var r = a([], t, true);
                f(r);
                for (var n = r.length - 1; n >= 0; n--) {
                    var o = r[n];
                    var i = p(e, o);
                    i.remove(false, false);
                }
            }
            t.removeClips = d;
            function h(e, t) {
                var clips = e && e.clips;
                var len = clips ? clips.numItems : 0;
                if (len <= 0) return null;
                var targetStr = String(t.ticks);
                var targetNum = Number(t.ticks);
                if (!isNaN(targetNum)) {
                    var lo = 0, hi = len - 1;
                    while (lo <= hi) {
                        var mid = (lo + hi) >> 1;
                        var mt = String(clips[mid].start.ticks);
                        if (mt === targetStr) return mid;
                        var mn = Number(mt);
                        if (mn < targetNum) lo = mid + 1;
                        else hi = mid - 1;
                    }
                    return null;
                }
                for (var r = 0; r < len; r++) {
                    var n = clips[r];
                    if (n.start.ticks === t.ticks) {
                        return r;
                    }
                }
                return null;
            }
            t.findClipIndexAtTime = h;
            function m(e, t, r, n) {
                var o = t === c.ClipType.Video ? e.videoTracks[r] : e.audioTracks[r];
                var i = h(o, n);
                if (i == null) return null;
                return {
                    type: t,
                    trackIndex: r,
                    clipIndex: i
                };
            }
            t.findClipLocationAtTime = m;
            function P(e, t) {
                var r = [];
                for (var n = 0, o = e; n < o.length; n++) {
                    var i = o[n];
                    var a = i.type === t.type && i.trackIndex === t.trackIndex;
                    if ((0, c.isClipLocationEqual)(i, t)) {
                        r.push(u({}, i));
                        r.push(u(u({}, i), {
                            clipIndex: i.clipIndex + 1
                        }));
                    } else if (a && i.clipIndex > t.clipIndex) {
                        r.push(u(u({}, i), {
                            clipIndex: i.clipIndex + 1
                        }));
                    } else {
                        r.push(u({}, i));
                    }
                }
                return r;
            }
            t.splitClipLocation = P;
        },
        5474: function(e, t, r) {
            "use strict";
            var n = r(8708);
            t.__esModule = true;
            t.console = void 0;
            var o = r(9388);
            t.console = {
                log: function() {
                    var e = [];
                    for (var t = 0; t < arguments.length; t++) {
                        e[t] = arguments[t];
                    }
                    var r = (0, o.map)(e, function(e) {
                        if (typeof e === "string") return e;
                        if (typeof e === "number") return e.toString();
                        return n.stringify(e);
                    });
                    $.writeln(r.join(" "));
                },
                dir: function() {
                    var e = [];
                    for (var t = 0; t < arguments.length; t++) {
                        e[t] = arguments[t];
                    }
                    var r = (0, o.map)(e, function(e) {
                        return n.stringify(e, undefined, 2);
                    });
                    $.writeln(r.join(" "));
                },
                time: function(e) {
                    if (e === void 0) {
                        e = "default";
                    }
                    i[e] = a();
                },
                timeEnd: function(e) {
                    if (e === void 0) {
                        e = "default";
                    }
                    var t = i[e];
                    if (t == null) return;
                    var r = a();
                    var n = r - t;
                    $.writeln("".concat(e, ": ").concat(n, " ms"));
                    delete i[e];
                }
            };
            var i = {};
            function a() {
                var e = new Date();
                return e.getTime();
            }
        },
        2883: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.describeError = t.reportDiagnostic = void 0;
            var n = r(8537);
            var o = r(9008);
            var i = r(5474);
            function a(e, t) {
                if (t === void 0) {
                    t = {};
                }
                i.console.log(e, t);
                (0, n.dispatchDiagnosticEvent)(e, t);
            }
            t.reportDiagnostic = a;
            function u(e) {
                if (e instanceof o.BaseError) return e.serialize();
                return String(e);
            }
            t.describeError = u;
        },
        4666: function(O, i, e) {
            "use strict";
            i.__esModule = true;
            i.findProjectItemRecursive = i.findBinByName = i.findAllACBins = i.findACBinDeep = i.findACBin = i.AMBIGUOUS_AC_BINS_MESSAGE = i.getOrCreateACBin = i.AC_BIN_NAME = i.normalizeProjectPath = i.getQEProject = i.activateProject = i.clearSequenceActivation = i.forgetSequenceActivation = i.rememberSequenceActivation = i.getSequenceProject = i.findSequenceProjects = i.getProjectRefsById = i.getProjectByRef = i.isActiveProject = i.isSameProject = i.projectRefKey = i.projectRef = i.getProjectByFilePath = void 0;
            var g = e(4530);
            var o = e(9008);
            var y = e(2883);
            var a = e(4016);
            function t(e) {
                for (var t = 0; t < app.projects.numProjects; t++) {
                    var r = app.projects[t];
                    if (r.path === e) return r;
                }
                return null;
            }
            i.getProjectByFilePath = t;
            function u(e) {
                return {
                    id: e.documentID,
                    path: E(e.path)
                };
            }
            i.projectRef = u;
            function r(e) {
                return "".concat(e.id, "\n").concat(e.path);
            }
            i.projectRefKey = r;
            function s(e, t) {
                return e.id === t.id && e.path === t.path;
            }
            i.isSameProject = s;
            function n(e) {
                var t = app.project;
                return t != null && s(u(t), e);
            }
            i.isActiveProject = n;
            function l(e) {
                for (var t = 0; t < app.projects.numProjects; t++) {
                    var r = app.projects[t];
                    if (r.documentID === e.id && E(r.path) === e.path) {
                        return r;
                    }
                }
                return null;
            }
            i.getProjectByRef = l;
            function c(e) {
                var t = [];
                for (var r = 0; r < app.projects.numProjects; r++) {
                    var n = app.projects[r];
                    if (n.documentID === e) t.push(u(n));
                }
                return t;
            }
            i.getProjectRefsById = c;
            function p(e) {
                var n = app.project;
                if (n != null && app.projects && app.projects.numProjects === 1 && n.activeSequence != null && String(n.activeSequence.sequenceID) === String(e.sequenceID)) {
                    return [ n ];
                }
                var t = e.sequenceID;
                var r = N(e);
                if (n != null && r != null && x(n.name, r) && (0, g.getSequenceById)(n, t) != null && d(n, r)) {
                    return [ n ];
                }
                var o = [];
                for (var i = 0; i < app.projects.numProjects; i++) {
                    var a = app.projects[i];
                    if ((0, g.getSequenceById)(a, t) != null) o.push(a);
                }
                if (o.length <= 1) return o;
                if (r != null) {
                    var u = Q(o, function(e) {
                        return x(e.name, r);
                    });
                    if (u.length > 0) o = u;
                }
                if (o.length <= 1) return o;
                return D(o, e);
            }
            i.findSequenceProjects = p;
            function f(e) {
                var t = p(e);
                return t.length === 1 ? t[0] : null;
            }
            i.getSequenceProject = f;
            function d(e, t) {
                var r = u(e);
                for (var n = 0; n < app.projects.numProjects; n++) {
                    var o = app.projects[n];
                    if (s(u(o), r)) continue;
                    if (o.documentID === r.id || x(o.name, t)) return false;
                }
                return true;
            }
            function N(e) {
                var t;
                try {
                    t = e.projectItem.treePath;
                } catch (e) {
                    return null;
                }
                var r = t.split("\\");
                for (var n = 0; n < r.length; n++) {
                    if (r[n].length > 0) return r[n];
                }
                return null;
            }
            var h = [ "254016000000", "508032000000", "762048000000", "1270080000000" ];
            function D(t, e) {
                var r = e.sequenceID;
                var n = [];
                var o = true;
                var i = m(e);
                if (i == null) return t;
                for (var a = 0; a < t.length; a++) {
                    var u = (0, g.getSequenceById)(t[a], r);
                    if (u == null) continue;
                    var s = m(u);
                    if (s == null) o = false;
                    n.push({
                        project: t[a],
                        sequence: u,
                        ticks: s
                    });
                }
                if (m(e) !== i) return t;
                if (o) {
                    var l = T(n, i);
                    if (l.length === 1) return l;
                    var c = U(l, r);
                    if (c != null) return [ c ];
                }
                if (!o) return t;
                var p = B(r, n, i);
                if (P === p) return t;
                var f = H(n, i);
                if (f == null) {
                    P = p;
                    return t;
                }
                try {
                    e.setPlayerPosition(f);
                } catch (e) {
                    (0, y.reportDiagnostic)("Could not move the playhead to probe the sequence owner", {
                        error: (0, y.describeError)(e)
                    });
                    return t;
                }
                try {
                    var d = m(e);
                    if (d == null || d === i) {
                        P = p;
                        return t;
                    }
                    var h = [];
                    var v = true;
                    for (var a = 0; a < n.length; a++) {
                        var s = m(n[a].sequence);
                        if (s == null) {
                            v = false;
                            continue;
                        }
                        if (s === d) h.push(n[a].project);
                    }
                    if (!v || h.length !== 1) {
                        P = p;
                        return t;
                    }
                    G(r, h[0]);
                    return h;
                } finally {
                    try {
                        e.setPlayerPosition(i);
                    } catch (e) {
                        (0, y.reportDiagnostic)("Failed to restore the playhead after probing the sequence owner", {
                            error: (0, y.describeError)(e)
                        });
                    }
                }
            }
            function m(e) {
                try {
                    return e.getPlayerPosition().ticks;
                } catch (e) {
                    return null;
                }
            }
            var v = null;
            var P = null;
            function B(e, t, r) {
                var n = [ e, r ];
                for (var o = 0; o < t.length; o++) {
                    n.push(t[o].project.documentID + "|" + E(t[o].project.path));
                }
                return n.join("\n");
            }
            var C = 0;
            function R(e) {
                if (C > 0) return;
                P = null;
                var t;
                try {
                    t = e.activeSequence;
                } catch (e) {
                    t = null;
                }
                v = t != null ? {
                    sequenceId: t.sequenceID,
                    project: u(e)
                } : null;
            }
            i.rememberSequenceActivation = R;
            function G(e, t) {
                v = {
                    sequenceId: e,
                    project: u(t)
                };
            }
            function z(e) {
                if (v != null && s(v.project, e)) v = null;
            }
            i.forgetSequenceActivation = z;
            function L() {
                v = null;
                P = null;
            }
            i.clearSequenceActivation = L;
            function U(e, t) {
                if (v == null || v.sequenceId !== t) return null;
                for (var r = 0; r < e.length; r++) {
                    if (s(u(e[r]), v.project)) return e[r];
                }
                return null;
            }
            function T(e, t) {
                var r = [];
                for (var n = 0; n < e.length; n++) {
                    if (e[n].ticks === t) r.push(e[n].project);
                }
                return r;
            }
            function H(e, t) {
                for (var r = 0; r < h.length; r++) {
                    var n = h[r];
                    if (n === t || T(e, n).length > 0) continue;
                    return n;
                }
                return null;
            }
            function x(e, t) {
                return I(e).toLowerCase() === I(t).toLowerCase();
            }
            function I(e) {
                return e.replace(/\.prproj$/i, "");
            }
            function Q(e, t) {
                var r = [];
                for (var n = 0; n < e.length; n++) {
                    if (t(e[n])) r.push(e[n]);
                }
                return r;
            }
            function K(e) {
                w(e, true);
            }
            i.activateProject = K;
            function w(e, t) {
                if (t === void 0) {
                    t = true;
                }
                if (k(qe.project, e.path)) {
                    return qe.project;
                }
                if ($(qe.project, e.path)) {
                    qe.project.init();
                    if (k(qe.project, e.path)) {
                        return qe.project;
                    }
                }
                if (t) {
                    W(e);
                    if (k(qe.project, e.path)) {
                        return qe.project;
                    }
                }
                throw new o.Exception('QE project "'.concat(e.name, '" is not available'), S(e));
            }
            i.getQEProject = w;
            function W(e) {
                var t = E(e.path);
                var r = null;
                for (var n = 0; n < app.projects.numProjects; n++) {
                    if (app.projects[n].path === e.path) {
                        r = app.projects[n];
                        break;
                    }
                }
                if (r == null) throw new o.Exception('Failed to locate project "'.concat(e.name, '".'), S(e));
                C++;
                try {
                    app.project = r;
                } finally {
                    C--;
                }
                if (qe.project == null) throw new o.Exception('Failed to activate QE project "'.concat(e.name, '"'), S(e));
                if (!k(qe.project, e.path)) {
                    qe.project.init();
                }
                if (qe.project == null || E(qe.project.path) !== t) throw new o.Exception('Failed to activate QE project "'.concat(e.name, '"'), S(e));
            }
            function S(t) {
                var r = false;
                var e = 0;
                try {
                    for (var n = 0; n < app.projects.numProjects; n++) {
                        if (t.documentID === app.projects[n].documentID) {
                            r = true;
                            e++;
                        }
                    }
                } catch (e) {}
                try {
                    return {
                        existing: r,
                        openProjectsSharingId: e,
                        app: {
                            name: t.name
                        },
                        qe: {
                            name: qe.project.name
                        },
                        pathsMatch: E(t.path) === E(qe.project.path)
                    };
                } catch (e) {
                    return {
                        existing: r,
                        name: t.name
                    };
                }
            }
            function k(e, t) {
                return b(e, t) && j(e);
            }
            function $(e, t) {
                return b(e, t) && !j(e);
            }
            function b(e, t) {
                try {
                    return e != null && E(e.path) === E(t);
                } catch (e) {
                    return false;
                }
            }
            function j(e) {
                try {
                    return e != null && typeof e.undoStackIndex === "function";
                } catch (e) {
                    return false;
                }
            }
            function E(e) {
                var t = e.replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "");
                t = t.replace(/\\/g, "/");
                if (/^[A-Za-z]:\//.test(t)) t = t.charAt(0).toLowerCase() + t.substring(1);
                return t;
            }
            i.normalizeProjectPath = E;
            i.AC_BIN_NAME = "Studio Composer";
            function X(e) {
                var t = _(e.rootItem);
                if (t.kind === "found") return t.bin;
                if (t.kind === "ambiguous") {
                    throw new o.Exception(i.AMBIGUOUS_AC_BINS_MESSAGE, {
                        candidates: t.candidates.length
                    });
                }
                return e.rootItem.createBin(i.AC_BIN_NAME);
            }
            i.getOrCreateACBin = X;
            i.AMBIGUOUS_AC_BINS_MESSAGE = "This project has several Studio Composer bins that each hold an undo history (an SC_UNDO_STATE bin), and there is no way to tell which one is in use. Drag one of the bins holding an SC_UNDO_STATE bin to the top level of the Project panel to continue.";
            function J(e) {
                return A(i.AC_BIN_NAME, e);
            }
            i.findACBin = J;
            function _(e) {
                var t = A(i.AC_BIN_NAME, e);
                if (t != null) return {
                    kind: "found",
                    bin: t
                };
                var r = [];
                q(i.AC_BIN_NAME, e, r);
                if (r.length === 0) return {
                    kind: "missing"
                };
                if (r.length === 1) return {
                    kind: "found",
                    bin: r[0]
                };
                var n = [];
                for (var o = 0; o < r.length; o++) {
                    if (Y(r[o])) n.push(r[o]);
                }
                if (n.length === 1) {
                    F(e, "Several Studio Composer bins are nested in this project; using the one holding the undo state bin", r, {
                        found: r.length
                    });
                    return {
                        kind: "found",
                        bin: n[0]
                    };
                }
                if (n.length === 0) {
                    F(e, "Several Studio Composer bins are nested in this project and none holds an undo state bin", r, {
                        found: r.length
                    });
                    return {
                        kind: "missing"
                    };
                }
                F(e, "More than one nested Studio Composer bin holds an undo state bin", r, {
                    found: r.length,
                    holders: n.length
                });
                return {
                    kind: "ambiguous",
                    candidates: r
                };
            }
            i.findACBinDeep = _;
            function Z(e) {
                var t = [];
                q(i.AC_BIN_NAME, e, t);
                return t;
            }
            i.findAllACBins = Z;
            var V = {};
            function F(e, t, r, n) {
                var o = e.nodeId;
                var i = t + "|" + r.length;
                if (V[o] === i) return;
                V[o] = i;
                (0, y.reportDiagnostic)(t, n);
            }
            function Y(e) {
                var t = e.children;
                for (var r = 0; r < t.numItems; r++) {
                    var n = t[r];
                    if (n.type === ProjectItemType.BIN && (0, a.isStateBinName)(n.name)) return true;
                }
                return false;
            }
            function q(e, t, r) {
                var n = t.children;
                for (var o = 0; o < n.numItems; o++) {
                    var i = n[o];
                    if (i.type !== ProjectItemType.BIN) continue;
                    if (i.name === e) r.push(i); else q(e, i, r);
                }
            }
            function A(e, t) {
                for (var r = 0; r < t.children.numItems; r++) {
                    var n = t.children[r];
                    if (n.type === ProjectItemType.BIN) {
                        if (n.name === e) return n;
                    }
                }
                return null;
            }
            i.findBinByName = A;
            function M(e, t) {
                for (var r = 0; r < e.children.numItems; r++) {
                    var n = e.children[r];
                    if (n.type == ProjectItemType.BIN) {
                        var o = M(n, t);
                        if (o) return o;
                    } else if (n.type == ProjectItemType.CLIP || n.type == ProjectItemType.FILE) {
                        if (t(n)) return n;
                    }
                }
                return null;
            }
            i.findProjectItemRecursive = M;
        },
        962: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.getQETrackPosition = t.getQETrack = t.withQEVisibleTracks = t.planTrackRenames = void 0;
            var l = r(4425);
            var d = r(5897);
            var c = r(9008);
            var i = r(4530);
            function s(e) {
                var t = new d.Set();
                for (var r = 0, n = e; r < n.length; r++) {
                    var o = n[r];
                    t.add(o.name);
                }
                var i = new d.Set();
                var a = [];
                for (var u = 0; u < e.length; u++) {
                    var s = e[u], l = s.name, c = s.id;
                    if (!i.has(l)) {
                        i.add(l);
                        continue;
                    }
                    var p = "".concat(l, " [").concat(c, "]");
                    for (var f = 2; t.has(p); f++) p = "".concat(l, " [").concat(c, "-").concat(f, "]");
                    t.add(p);
                    a.push({
                        index: u,
                        tempName: p
                    });
                }
                return a;
            }
            t.planTrackRenames = s;
            var o = new d.Set();
            function n(e, t) {
                var r = e.sequenceID;
                if (o.has(r)) return t();
                var n = [];
                o.add(r);
                try {
                    a(e.videoTracks, l.ClipType.Video, n);
                    a(e.audioTracks, l.ClipType.Audio, n);
                    return t();
                } finally {
                    o["delete"](r);
                    u(e, n);
                }
            }
            t.withQEVisibleTracks = n;
            function a(e, t, r) {
                var n = C(e);
                for (var o = 0, i = s(n); o < i.length; o++) {
                    var a = i[o];
                    var u = n[a.index];
                    r.push({
                        type: t,
                        id: u.id,
                        name: u.name
                    });
                    e[a.index].name = a.tempName;
                }
            }
            function u(e, t) {
                for (var r = 0, n = t; r < n.length; r++) {
                    var o = n[r];
                    var i = T(e, o.type);
                    for (var a = 0; a < i.numTracks; a++) {
                        if (i[a].id === o.id) {
                            i[a].name = o.name;
                            break;
                        }
                    }
                }
            }
            function p(e, t, r) {
                var n = (0, i.getQESequence)(e);
                var o = h(e, n, t, r);
                return I(n, t, o);
            }
            t.getQETrack = p;
            function f(e, t, r) {
                return h(e, (0, i.getQESequence)(e), t, r);
            }
            t.getQETrackPosition = f;
            function h(e, t, r, n) {
                var o = T(e, r);
                if (n < 0 || n >= o.numTracks) throw new c.Exception("Invalid track index");
                var i = o[n].id;
                var a = x(t, r);
                if (n < a && g(I(t, r, n).id, i)) {
                    return n;
                }
                for (var u = 0; u < a; u++) {
                    if (g(I(t, r, u).id, i)) return u;
                }
                throw v(e, t, r, n);
            }
            function v(e, t, r, n) {
                var o = T(e, r);
                var i = String(o[n].name);
                var a = y(r, n);
                var u = {
                    trackType: r === l.ClipType.Audio ? "audio" : "video",
                    trackIndex: n,
                    trackName: i,
                    trackId: o[n].id,
                    tracks: m(e, r),
                    qeTracks: P(t, r)
                };
                for (var s = 0; s < n; s++) {
                    if (String(o[s].name) !== i) continue;
                    return new c.UserError("Track ".concat(a, " has the same name as track ").concat(y(r, s), ' ("').concat(i, "\"), which Premiere's ") + "scripting cannot handle. Rename one of the two tracks and try again.", u);
                }
                return new c.Exception("Track ".concat(a, ' ("').concat(i, '") is not visible to QE'), u);
            }
            function g(e, t) {
                return String(e) === String(t);
            }
            function y(e, t) {
                return "".concat(e === l.ClipType.Audio ? "A" : "V").concat(t + 1);
            }
            function m(e, t) {
                var r = [];
                for (var n = 0, o = C(T(e, t)); n < o.length; n++) {
                    var i = o[n];
                    r.push("".concat(i.name, "#").concat(i.id));
                }
                return r;
            }
            function P(e, t) {
                var r = [];
                for (var n = 0; n < x(e, t); n++) {
                    var o = I(e, t, n);
                    r.push("".concat(o.name, "#").concat(o.id));
                }
                return r;
            }
            function C(e) {
                var t = [];
                for (var r = 0; r < e.numTracks; r++) {
                    t.push({
                        name: String(e[r].name),
                        id: e[r].id
                    });
                }
                return t;
            }
            function T(e, t) {
                return t === l.ClipType.Audio ? e.audioTracks : e.videoTracks;
            }
            function x(e, t) {
                return t === l.ClipType.Audio ? e.numAudioTracks : e.numVideoTracks;
            }
            function I(e, t, r) {
                return t === l.ClipType.Audio ? e.getAudioTrackAt(r) : e.getVideoTrackAt(r);
            }
        },
        1153: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.RefKeyedStore = void 0;
            var n = r(4666);
            var o = function() {
                function e() {
                    this.items = {};
                }
                e.prototype.get = function(e, t) {
                    var r = (0, n.projectRefKey)(e);
                    if (this.items[r] == null) {
                        this.items[r] = t();
                    }
                    return this.items[r];
                };
                e.prototype.find = function(e) {
                    var t;
                    return (t = this.items[(0, n.projectRefKey)(e)]) !== null && t !== void 0 ? t : null;
                };
                e.prototype.remove = function(e) {
                    delete this.items[(0, n.projectRefKey)(e)];
                };
                return e;
            }();
            t.RefKeyedStore = o;
        },
        4530: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.timeToSequenceTimecode = t.getSequenceFrameRate = t.getSequenceFrameSize = t.getSequenceByName = t.getSequenceByProjectItem = t.getSequenceById = t.getQESequence = void 0;
            var n = r(9008);
            function o(e) {
                var t = qe.project.getActiveSequence();
                if ((t === null || t === void 0 ? void 0 : t.guid) === e.sequenceID) {
                    return t;
                }
                throw new n.Exception("QE sequence does not match requested sequence");
            }
            t.getQESequence = o;
            function i(e, t) {
                for (var r = 0; r < e.sequences.numSequences; r++) {
                    var n = e.sequences[r];
                    if (n.sequenceID === t) return n;
                }
                return null;
            }
            t.getSequenceById = i;
            function a(e, t) {
                for (var r = 0; r < e.sequences.numSequences; r++) {
                    var n = e.sequences[r];
                    if (n.projectItem.treePath === t.treePath) return n;
                }
                return null;
            }
            t.getSequenceByProjectItem = a;
            function u(e, t) {
                for (var r = 0; r < e.sequences.numSequences; r++) {
                    var n = e.sequences[r];
                    if (n.name === t) return n;
                }
                return null;
            }
            t.getSequenceByName = u;
            function s(e) {
                return [ e.frameSizeHorizontal, e.frameSizeVertical ];
            }
            t.getSequenceFrameSize = s;
            function l(e) {
                var t = new Time();
                t.ticks = e.timebase;
                return t;
            }
            t.getSequenceFrameRate = l;
            function c(e, t) {
                return e.getFormatted(l(t), t.videoDisplayFormat);
            }
            t.timeToSequenceTimecode = c;
        },
        4016: function(e, o) {
            "use strict";
            o.__esModule = true;
            o.isStateBinName = o.parseStateName = o.doneName = o.openName = o.STATE_BIN_NAME = void 0;
            o.STATE_BIN_NAME = "SC_UNDO_STATE";
            var i = "_";
            var a = "_done";
            function t(e) {
                return o.STATE_BIN_NAME + i + e;
            }
            o.openName = t;
            function r(e) {
                return t(e) + a;
            }
            o.doneName = r;
            function n(e) {
                if (e === o.STATE_BIN_NAME) return {
                    kind: "origin"
                };
                var t = o.STATE_BIN_NAME + i;
                if (e.indexOf(t) !== 0) return null;
                var r = e.substring(t.length);
                var n = "open";
                if (r.length >= a.length && r.substring(r.length - a.length) === a) {
                    r = r.substring(0, r.length - a.length);
                    n = "done";
                }
                if (r.length === 0) return null;
                return {
                    kind: "token",
                    token: r,
                    form: n
                };
            }
            o.parseStateName = n;
            function u(e) {
                return n(e) !== null;
            }
            o.isStateBinName = u;
        },
        8234: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.isTimeEqual = t.timeFromFraction = t.timeFromFrames = t.roundToNextFrame = t.subtractTimeValues = t.addTimeValues = t.timeFromTicks = t.ticksFromTime = t.createTimeValue = void 0;
            function r(e) {
                var t = new Time();
                t.seconds = e;
                return t;
            }
            t.createTimeValue = r;
            function o(e) {
                return parseInt(e.ticks, 10);
            }
            t.ticksFromTime = o;
            function i(e) {
                var t = new Time();
                t.ticks = e.toString();
                return t;
            }
            t.timeFromTicks = i;
            function n(e, t) {
                return i(o(e) + o(t));
            }
            t.addTimeValues = n;
            function a(e, t) {
                return i(o(e) - o(t));
            }
            t.subtractTimeValues = a;
            function u(e, t) {
                var r = o(e);
                var n = o(t);
                return i(Math.ceil(r / n) * n);
            }
            t.roundToNextFrame = u;
            function s(e, t) {
                return i(e * o(t));
            }
            t.timeFromFrames = s;
            var l = o(r(1));
            function c(e) {
                return i(l * e[0] / e[1]);
            }
            t.timeFromFraction = c;
            function p(e, t) {
                return e.ticks === t.ticks;
            }
            t.isTimeEqual = p;
        },
        4339: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.CompositionItem = void 0;
            var r = function() {
                function e() {}
                return e;
            }();
            t.CompositionItem = r;
        },
        4559: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.isControlIgnored = t.isDurationControl = t.isCaptionGroup = t.isMetadataGroup = t.getControlTreePath = t.buildControlTree = t.ControlType = void 0;
            var n = r(4512);
            var o = r(9388);
            var v;
            (function(e) {
                e[e["Checkbox"] = 1] = "Checkbox";
                e[e["Slider"] = 2] = "Slider";
                e[e["Angle"] = 3] = "Angle";
                e[e["Color"] = 4] = "Color";
                e[e["Point2D"] = 5] = "Point2D";
                e[e["Text"] = 6] = "Text";
                e[e["Comment"] = 8] = "Comment";
                e[e["Point2DExt"] = 9] = "Point2DExt";
                e[e["Group"] = 10] = "Group";
                e[e["Dropdown"] = 13] = "Dropdown";
                e[e["Media"] = 14] = "Media";
            })(v || (t.ControlType = v = {}));
            function i(e) {
                var t = {};
                for (var r = 0; r < e.length; r++) {
                    var n = e[r];
                    var o = {
                        control: n,
                        originalIndex: r,
                        parent: null,
                        children: []
                    };
                    t[n.id] = o;
                }
                for (var i = 0, a = e; i < a.length; i++) {
                    var n = a[i];
                    if (n.type == v.Group) {
                        for (var u = 0, s = n.children; u < s.length; u++) {
                            var l = s[u];
                            var c = t[l];
                            var p = t[n.id];
                            c.parent = p;
                            p.children.push(c);
                        }
                    }
                }
                var f = [];
                for (var d = 0, h = e; d < h.length; d++) {
                    var n = h[d];
                    var o = t[n.id];
                    if (o.parent == null) {
                        f.push(o);
                    }
                }
                return f;
            }
            t.buildControlTree = i;
            function a(e) {
                var t = e.parent ? a(e.parent) : [];
                return t.concat([ e.control.name ]);
            }
            t.getControlTreePath = a;
            function u(e) {
                return e.type === v.Group && e.name === "Mister Horse Metadata";
            }
            t.isMetadataGroup = u;
            function s(e) {
                return e.type === v.Group && e.name === "Mister Horse Captions";
            }
            t.isCaptionGroup = s;
            function l(e, t) {
                return e.name === "Duration" && t == null;
            }
            t.isDurationControl = l;
            function c(e, t) {
                if (t.length === 0) return false;
                var r = a(e).join(">");
                return (0, o.some)(t, function(e) {
                    return (0, n.matchWildcardPattern)(e, r);
                });
            }
            t.isControlIgnored = c;
        },
        9932: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.Events = void 0;
            var r = function() {
                function e() {}
                return e;
            }();
            t.Events = r;
        },
        3149: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.History = void 0;
            var r = function() {
                function e() {}
                return e;
            }();
            t.History = r;
        },
        2722: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.ColorMap = t.Palette = void 0;
            var o = r(5521);
            var u = r(2037);
            var n = function() {
                function n(e, t, r, n) {
                    this.id = e;
                    this.name = t;
                    this.groupId = r;
                    this.colors = n;
                }
                n.createUserPalette = function(e, t, r) {
                    return new n((0, o.nanoid)(), e, t, r);
                };
                n.prototype.getId = function() {
                    return this.id;
                };
                n.prototype.getName = function() {
                    return this.name;
                };
                n.prototype.getGroupId = function() {
                    return this.groupId;
                };
                n.prototype.getColors = function() {
                    return this.colors;
                };
                n.prototype.serialize = function() {
                    return {
                        id: this.id,
                        name: this.name,
                        colors: this.colors.getHexValues()
                    };
                };
                return n;
            }();
            t.Palette = n;
            var i = function() {
                function e(e) {
                    if (e === void 0) {
                        e = [];
                    }
                    this.entries = e;
                }
                e.prototype.getSize = function() {
                    return this.entries.length;
                };
                e.prototype.getEntries = function() {
                    return this.entries;
                };
                e.prototype.hasColor = function(e) {
                    return this.getColorValue(e) != null;
                };
                e.prototype.getColorValue = function(e) {
                    for (var t = 0, r = this.entries; t < r.length; t++) {
                        var n = r[t], o = n[0], i = n[1];
                        if (o === e) {
                            return i;
                        }
                    }
                    return null;
                };
                e.prototype.addColorValue = function(e, t) {
                    this.entries.push([ e, t ]);
                };
                e.prototype.getHexValues = function() {
                    var e = [];
                    for (var t = 0, r = this.entries; t < r.length; t++) {
                        var n = r[t], o = n[1];
                        e.push((0, u.colorToHexString)(o));
                    }
                    return e;
                };
                e.prototype.isEqual = function(e) {
                    if (this.getSize() !== e.getSize()) return false;
                    for (var t = 0, r = this.entries; t < r.length; t++) {
                        var n = r[t], o = n[0], i = n[1];
                        var a = e.getColorValue(o);
                        if (a == null || !(0, u.isColorValueEqual)(i, a)) {
                            return false;
                        }
                    }
                    return true;
                };
                return e;
            }();
            t.ColorMap = i;
        },
        9860: function(e, t, r) {
            "use strict";
            var n = r(9185);
            var i = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.AggregateProperty = void 0;
            var o = r(7638);
            var s = r(9388);
            var a = function(u) {
                i(o, u);
                function o() {
                    var e = u !== null && u.apply(this, arguments) || this;
                    e.properties = [];
                    e.attributes = undefined;
                    return e;
                }
                o.fromProperty = function(e) {
                    if (e instanceof o) return e;
                    var t = new o(e.events, e.name);
                    t.addProperty(e);
                    return t;
                };
                o.prototype.getAggregatedProperties = function() {
                    return this.properties;
                };
                o.prototype.getAttributes = function() {
                    return this.attributes;
                };
                o.prototype.setAttributes = function(e) {
                    this.attributes = e;
                };
                o.prototype.addProperty = function(e) {
                    var t;
                    var r = e.getValueDefinition();
                    var n = this.definition != null ? this.definition.mergeWith(r) : r;
                    if (n == null) return false;
                    this.definition = n;
                    if (e instanceof o) {
                        (t = this.properties).push.apply(t, e.properties);
                    } else {
                        this.properties.push(e);
                    }
                    return true;
                };
                o.prototype.isResetSupported = function() {
                    return (0, s.every)(this.properties, function(e) {
                        return e.isResetSupported();
                    });
                };
                o.prototype.shouldIncludeInPreset = function() {
                    return (0, s.every)(this.properties, function(e) {
                        return e.shouldIncludeInPreset();
                    });
                };
                o.prototype.getValueDefinition = function() {
                    if (this.definition == null) {
                        throw new Error("Value definition not set for aggregate property");
                    }
                    return this.definition;
                };
                o.prototype.fetchValueFromSource = function() {
                    var e = (0, s.map)(this.properties, function(e) {
                        return e.fetchValueFromSource();
                    });
                    return n.all(e).then(function(e) {
                        if (e.length === 0) return null;
                        var t = e[0];
                        for (var r = 1; r < e.length; r++) {
                            var n = e[r];
                            if ((0, s.isArray)(n) && (0, s.isArray)(t)) {
                                t = l(t, n);
                                continue;
                            }
                            if (n !== t) {
                                return null;
                            }
                        }
                        return t;
                    });
                };
                o.prototype.updateValueInSource = function(t, r) {
                    var e = (0, s.map)(this.properties, function(e) {
                        return e.updateValueInSource(t, r);
                    });
                    return n.all(e).then(function() {});
                };
                o.prototype.resetValueInSource = function() {
                    var e = (0, s.map)(this.properties, function(e) {
                        return e.resetValueInSource();
                    });
                    return n.all(e).then(function() {});
                };
                o.prototype.getActionNames = function() {
                    var r = this;
                    var n = u.prototype.getActionNames.call(this);
                    if (this.properties.length === 0) return n;
                    var e = [];
                    for (var t in this.properties[0].actions) {
                        e.push(t);
                    }
                    var o = function(t) {
                        e = (0, s.filter)(e, function(e) {
                            return r.properties[t].actions[e] != null;
                        });
                    };
                    for (var i = 1; i < this.properties.length; i++) {
                        o(i);
                    }
                    var a = function(t) {
                        if (!(0, s.some)(e, function(e) {
                            return e === n[t];
                        })) e.push(n[t]);
                    };
                    for (var i = 0; i < n.length; i++) {
                        a(i);
                    }
                    return e;
                };
                o.prototype.callAction = function(t, r) {
                    if (this.actions[t]) {
                        return u.prototype.callAction.call(this, t, r);
                    }
                    if (this.properties.length === 0) {
                        return u.prototype.callAction.call(this, t, r);
                    }
                    return n.all((0, s.map)(this.properties, function(e) {
                        return e.callAction(t, r);
                    })).then(function(e) {
                        return e[0];
                    });
                };
                return o;
            }(o.Property);
            t.AggregateProperty = a;
            function l(e, t) {
                if (e.length !== t.length) return null;
                var r = e.slice();
                for (var n = 0; n < e.length; n++) {
                    if (e[n] !== t[n]) {
                        r[n] = null;
                    }
                }
                return r;
            }
        },
        6280: function(e, t, r) {
            "use strict";
            var u = r(9185);
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.PaletteProperty = void 0;
            var o = r(7638);
            var s = r(2722);
            var l = r(5938);
            var c = r(3721);
            var p = r(2037);
            var f = r(9388);
            var i = function(i) {
                n(a, i);
                function a(e, t, r, n) {
                    var o = i.call(this, e, "Color Palette") || this;
                    o.repository = t;
                    o.paletteGroupId = r;
                    o.properties = n;
                    o.valueDefinition = new l.PaletteValueDefinition(o.paletteGroupId, o.getPaletteCollection());
                    return o;
                }
                a.create = function(e, t, r, n) {
                    var o = d(r);
                    return new a(e, t, n, o);
                };
                a.prototype.shouldIncludeInPreset = function() {
                    return false;
                };
                a.prototype.getValueDefinition = function() {
                    return this.valueDefinition;
                };
                a.prototype.fetchValueFromSource = function() {
                    var e = this;
                    var t = this.getAllPalettes();
                    var r = (0, f.map)(t, function(t) {
                        return e.matchPalette(t).then(function(e) {
                            return [ t, e ];
                        });
                    });
                    return u.all(r).then(function(e) {
                        for (var t = 0, r = e; t < r.length; t++) {
                            var n = r[t], o = n[0], i = n[1];
                            if (i) return o.getId();
                        }
                        return "";
                    });
                };
                a.prototype.updateValueInSource = function(e, t) {
                    if (t) return u.reject(new Error("Relative update not supported"));
                    var r = this.getPaletteById(e);
                    var n = r.getColors();
                    var o = (0, f.map)(this.properties, function(e) {
                        var t = n.getColorValue(e.name);
                        if (t == null) return u.resolve();
                        return e.updateValueInSource(t, false);
                    });
                    return u.all(o).then(function() {});
                };
                a.prototype.savePalette = function(t) {
                    var r = this;
                    var n = new s.ColorMap();
                    var e = (0, f.map)(this.properties, function(t) {
                        return t.fetchValueFromSource().then(function(e) {
                            n.addColorValue(t.name, e);
                        });
                    });
                    return u.all(e).then(function() {
                        var e = s.Palette.createUserPalette(t, r.paletteGroupId, n);
                        r.repository.addUserPalette(e);
                    });
                };
                a.prototype.getPaletteCollection = function() {
                    if (!this.paletteGroupId) return c.emptyPaletteCollection;
                    var e = [];
                    for (var t = 0, r = this.properties; t < r.length; t++) {
                        var n = r[t];
                        e.push(n.name);
                    }
                    return this.repository.getPalettes(this.paletteGroupId, e);
                };
                a.prototype.getAllPalettes = function() {
                    var e = this.getPaletteCollection();
                    return [].concat(e.user, e.similar, e.product);
                };
                a.prototype.getPaletteById = function(e) {
                    var t = this.getAllPalettes();
                    for (var r = 0, n = t; r < n.length; r++) {
                        var o = n[r];
                        if (o.getId() === e) {
                            return o;
                        }
                    }
                    throw new Error("Palette not found");
                };
                a.prototype.matchPalette = function(e) {
                    var r = e.getColors();
                    if (r.getSize() !== this.properties.length) return u.resolve(false);
                    var t = (0, f.map)(this.properties, function(e) {
                        var t = r.getColorValue(e.name);
                        if (t == null) return false;
                        return e.fetchValueFromSource().then(function(e) {
                            return (0, p.isColorValueEqual)(t, e);
                        });
                    });
                    return u.all(t).then(function(e) {
                        return (0, f.every)(e, function(e) {
                            return e;
                        });
                    });
                };
                return a;
            }(o.Property);
            t.PaletteProperty = i;
            function d(e) {
                var t;
                var r = [];
                if (((t = e.property) === null || t === void 0 ? void 0 : t.getValueDefinition().getName()) === "Color") {
                    r.push(e.property);
                }
                for (var n = 0, o = e.children; n < o.length; n++) {
                    var i = o[n];
                    r.push.apply(r, d(i));
                }
                return r;
            }
        },
        924: function(e, t, r) {
            "use strict";
            var s = r(9185);
            var n = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.PresetProperty = t.PresetValueDefinition = void 0;
            var o = r(7638);
            var i = r(6373);
            var a = r(5938);
            var l = function(e) {
                n(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "PropertyTreePreset";
                };
                return t;
            }(a.ValueDefinition);
            t.PresetValueDefinition = l;
            var u = function(u) {
                n(e, u);
                function e(e, t, r, n, o, i) {
                    var a = u.call(this, e, t) || this;
                    a.history = r;
                    a.repository = n;
                    a.tree = o;
                    a.mogrtName = i;
                    a.registerAction("getAvailablePresets", a.getAvailablePresets);
                    a.registerAction("apply", a.applyPreset);
                    a.registerAction("saveAs", a.savePreset);
                    a.registerAction("remove", a.removePreset);
                    return a;
                }
                e.prototype.shouldIncludeInPreset = function() {
                    return false;
                };
                e.prototype.wantsRevealEditTab = function() {
                    return false;
                };
                e.prototype.getValueDefinition = function() {
                    return new l();
                };
                e.prototype.fetchValueFromSource = function() {
                    return s.resolve(null);
                };
                e.prototype.updateValueInSource = function(e, t) {
                    return s.resolve();
                };
                e.prototype.getPresetCollection = function() {
                    var e = this.repository.getPresets();
                    return i.TreePresetCollection.createForTree(e, this.tree, this.mogrtName);
                };
                e.prototype.getAvailablePresets = function() {
                    var e = this.getPresetCollection();
                    var t = {
                        presets: [],
                        matchingPreset: null
                    };
                    var r = e.getCompatiblePresets();
                    for (var n = 0, o = r; n < o.length; n++) {
                        var i = o[n];
                        t.presets.push({
                            id: i.getId(),
                            name: i.getName()
                        });
                    }
                    var a = e.getMatchingPreset();
                    if (a) t.matchingPreset = a.getId();
                    return s.resolve(t);
                };
                e.prototype.applyPreset = function(e) {
                    var t = this;
                    var r = this.getPresetCollection();
                    var n = r.getPresetById(e.id);
                    if (!n) return s.resolve(false);
                    return this.history.executeTransaction(function() {
                        return n.applyToTree(t.tree);
                    }).then(function() {
                        return true;
                    });
                };
                e.prototype.savePreset = function(e) {
                    var t = i.TreePreset.createFromTree(this.tree, e.name, this.mogrtName);
                    this.repository.savePreset(t);
                    return s.resolve();
                };
                e.prototype.removePreset = function(e) {
                    this.repository.deletePreset(e.id);
                    return s.resolve();
                };
                return e;
            }(o.Property);
            t.PresetProperty = u;
        },
        7638: function(e, t, r) {
            "use strict";
            var n = r(9185);
            t.__esModule = true;
            t.Property = void 0;
            var o = function() {
                function e(e, t) {
                    this.actions = {};
                    this.events = e;
                    this.id = a();
                    this.name = t;
                }
                e.prototype.isResetSupported = function() {
                    return false;
                };
                e.prototype.shouldIncludeInPreset = function() {
                    return true;
                };
                e.prototype.getValue = function() {
                    return this.value;
                };
                e.prototype.setValue = function(e, t) {
                    var r = this;
                    return this.updateValueInSource(e, t).then(function() {
                        return r.updateValue();
                    });
                };
                e.prototype.resetValue = function() {
                    var e = this;
                    if (!this.isResetSupported()) return n.resolve();
                    return this.resetValueInSource().then(function() {
                        return e.updateValue();
                    });
                };
                e.prototype.initializeValue = function() {
                    var t = this;
                    return this.fetchValueFromSource().then(function(e) {
                        t.value = e;
                    });
                };
                e.prototype.updateValue = function() {
                    var r = this;
                    return this.fetchValueFromSource().then(function(e) {
                        var t = r.getValueDefinition();
                        if (t.isValueEqual(r.value, e)) return;
                        r.value = e;
                        r.events.notifyPropertyValueChanged(r.id, e);
                    });
                };
                e.prototype.serialize = function() {
                    var e = this.getValueDefinition();
                    return {
                        id: this.id,
                        name: this.name,
                        resetSupported: this.isResetSupported(),
                        def: e.serialize(),
                        valueType: e.getName(),
                        value: this.getValue(),
                        actions: this.getActionNames(),
                        attributes: this.getAttributes()
                    };
                };
                e.prototype.resetValueInSource = function() {
                    return n.resolve();
                };
                e.prototype.wantsRevealEditTab = function() {
                    return true;
                };
                e.prototype.registerAction = function(e, t) {
                    var r = this;
                    if (this.actions[e]) {
                        throw new Error("Action ".concat(e, " already registered"));
                    }
                    this.actions[e] = function(e) {
                        return t.call(r, e);
                    };
                };
                e.prototype.getActionNames = function() {
                    var e = [];
                    for (var t in this.actions) {
                        e.push(t);
                    }
                    return e;
                };
                e.prototype.callAction = function(e, t) {
                    if (!this.actions[e]) {
                        throw new Error("Action ".concat(e, " not registered"));
                    }
                    return this.actions[e](t);
                };
                e.prototype.getAttributes = function() {
                    return;
                };
                return e;
            }();
            t.Property = o;
            var i = 1;
            function a() {
                var e = i++;
                return e.toString(16);
            }
        },
        5938: function(e, t, r) {
            "use strict";
            var a = this && this.__extends || function() {
                var n = function(e, t) {
                    n = Object.setPrototypeOf || {
                        __proto__: []
                    } instanceof Array && function(e, t) {
                        e.__proto__ = t;
                    } || function(e, t) {
                        for (var r in t) if (Object.prototype.hasOwnProperty.call(t, r)) e[r] = t[r];
                    };
                    return n(e, t);
                };
                return function(e, t) {
                    if (typeof t !== "function" && t !== null) throw new TypeError("Class extends value " + String(t) + " is not a constructor or null");
                    n(e, t);
                    function r() {
                        this.constructor = e;
                    }
                    e.prototype = t === null ? Object.create(t) : (r.prototype = t.prototype, 
                    new r());
                };
            }();
            t.__esModule = true;
            t.createValueDefinitionFromControl = t.MediaValueDefinition = t.CommentValueDefinition = t.PaletteValueDefinition = t.TimeValueDefinition = t.DropdownValueDefinition = t.Point2DValueDefinition = t.ColorValueDefinition = t.AngleValueDefinition = t.SliderValueDefinition = t.CheckboxValueDefinition = t.NoValueDefinition = t.ValueDefinition = void 0;
            var o = r(9388);
            var n = r(4559);
            var u = r(8736);
            var i = r(2037);
            var s = r(951);
            var l = function() {
                function e() {}
                e.prototype.mergeWith = function(e) {
                    if (this.getName() !== e.getName()) return null;
                    return this;
                };
                e.prototype.isValueValid = function(e) {
                    return true;
                };
                e.prototype.isValueEqual = function(e, t) {
                    return e === t;
                };
                e.prototype.serialize = function() {
                    return {};
                };
                return e;
            }();
            t.ValueDefinition = l;
            var c = function(e) {
                a(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "NoValue";
                };
                return t;
            }(l);
            t.NoValueDefinition = c;
            var p = function(e) {
                a(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "Checkbox";
                };
                t.prototype.isValueValid = function(e) {
                    return typeof e === "boolean";
                };
                return t;
            }(l);
            t.CheckboxValueDefinition = p;
            var f = function(o) {
                a(r, o);
                function r(e, t, r) {
                    var n = o.call(this) || this;
                    n.sliderMin = e;
                    n.sliderMax = t;
                    n.percent = r;
                    return n;
                }
                r.prototype.getName = function() {
                    return "Slider";
                };
                r.prototype.mergeWith = function(e) {
                    if (e instanceof r) {
                        var t = this.getRangeOverlap(e);
                        if (t != null && this.percent === e.percent) {
                            return new r(t[0], t[1], this.percent);
                        } else {
                            return null;
                        }
                    }
                    return null;
                };
                r.prototype.isValueValid = function(e) {
                    return typeof e === "number";
                };
                r.prototype.isValueEqual = function(e, t) {
                    return (0, u.isNumberClose)(e, t);
                };
                r.prototype.serialize = function() {
                    return {
                        sliderMin: this.sliderMin,
                        sliderMax: this.sliderMax,
                        validMin: this.sliderMin,
                        validMax: this.sliderMax,
                        precision: 2,
                        percent: this.percent,
                        suffix: ""
                    };
                };
                r.prototype.getRangeOverlap = function(e) {
                    var t = Math.max(this.sliderMin, e.sliderMin);
                    var r = Math.min(this.sliderMax, e.sliderMax);
                    if (r - t > .9) {
                        return [ t, r ];
                    } else {
                        return null;
                    }
                };
                return r;
            }(l);
            t.SliderValueDefinition = f;
            var d = function(e) {
                a(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "Angle";
                };
                t.prototype.isValueValid = function(e) {
                    return typeof e === "number";
                };
                t.prototype.isValueEqual = function(e, t) {
                    return (0, u.isNumberClose)(e, t);
                };
                return t;
            }(l);
            t.AngleValueDefinition = d;
            var h = function(e) {
                a(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "Color";
                };
                t.prototype.isValueValid = function(e) {
                    return (0, i.isColorValue)(e);
                };
                t.prototype.isValueEqual = function(e, t) {
                    if ((0, i.isColorValue)(e) && (0, i.isColorValue)(t)) {
                        return (0, i.isColorValueEqual)(e, t);
                    }
                    return false;
                };
                return t;
            }(l);
            t.ColorValueDefinition = h;
            var v = function(n) {
                a(e, n);
                function e(e, t) {
                    var r = n.call(this) || this;
                    r.percent = e;
                    r.constrained = t;
                    return r;
                }
                e.prototype.getName = function() {
                    return "Point";
                };
                e.prototype.serialize = function() {
                    return {
                        dimensions: 2,
                        percent: this.percent,
                        constrained: this.constrained
                    };
                };
                e.prototype.isValueValid = function(e) {
                    return (0, o.isNumberOrNullArray)(e) && e.length === 2;
                };
                e.prototype.isValueEqual = function(e, t) {
                    if ((0, o.isNumberArray)(e) && (0, o.isNumberArray)(t)) {
                        return (0, s.isPointValueEqual)(e, t);
                    }
                    return false;
                };
                return e;
            }(l);
            t.Point2DValueDefinition = v;
            var g = function(r) {
                a(e, r);
                function e(e) {
                    var t = r.call(this) || this;
                    t.options = e;
                    return t;
                }
                e.prototype.getName = function() {
                    return "Dropdown";
                };
                e.prototype.serialize = function() {
                    return {
                        options: this.options
                    };
                };
                e.prototype.isValueValid = function(e) {
                    return typeof e === "number" && this.hasOption(e);
                };
                e.prototype.hasOption = function(e) {
                    return e > 0 && e <= this.options.length;
                };
                return e;
            }(l);
            t.DropdownValueDefinition = g;
            var y = function(i) {
                a(e, i);
                function e(e, t, r, n) {
                    var o = i.call(this) || this;
                    o.frameDuration = e;
                    o.dropFrame = t;
                    o.validMin = r;
                    o.validMax = n;
                    return o;
                }
                e.prototype.getName = function() {
                    return "Time";
                };
                e.prototype.isValueValid = function(e) {
                    return typeof e === "number";
                };
                e.prototype.isValueEqual = function(e, t) {
                    return (0, u.isNumberClose)(e, t);
                };
                e.prototype.serialize = function() {
                    return {
                        frameDuration: this.frameDuration,
                        dropframe: this.dropFrame,
                        validMin: this.validMin,
                        validMax: this.validMax
                    };
                };
                return e;
            }(l);
            t.TimeValueDefinition = y;
            var m = function(n) {
                a(t, n);
                function t(e, t) {
                    var r = n.call(this) || this;
                    r.paletteGroupId = e;
                    r.palettes = t;
                    return r;
                }
                t.prototype.getName = function() {
                    return "Palette";
                };
                t.prototype.mergeWith = function(e) {
                    if (e instanceof t && this.paletteGroupId === e.paletteGroupId) {
                        return this;
                    }
                    return null;
                };
                t.prototype.serialize = function() {
                    return {
                        availablePalettes: {
                            predefined: T(this.palettes.product),
                            user: T(this.palettes.user),
                            similar: T(this.palettes.similar)
                        }
                    };
                };
                return t;
            }(l);
            t.PaletteValueDefinition = m;
            var P = function(r) {
                a(e, r);
                function e(e) {
                    var t = r.call(this) || this;
                    t.comment = e;
                    return t;
                }
                e.prototype.getName = function() {
                    return "Comment";
                };
                e.prototype.serialize = function() {
                    return {
                        comment: this.comment
                    };
                };
                return e;
            }(l);
            t.CommentValueDefinition = P;
            var C = function(e) {
                a(t, e);
                function t() {
                    return e !== null && e.apply(this, arguments) || this;
                }
                t.prototype.getName = function() {
                    return "Media Replacement";
                };
                t.prototype.isValueValid = function() {
                    return false;
                };
                return t;
            }(l);
            t.MediaValueDefinition = C;
            function T(e) {
                var t = [];
                for (var r = 0, n = e; r < n.length; r++) {
                    var o = n[r];
                    t.push(o.serialize());
                }
                return t;
            }
            function x(e, t) {
                switch (e.type) {
                  case n.ControlType.Checkbox:
                    return new p();

                  case n.ControlType.Slider:
                    {
                        var r = I(e, t);
                        return new f(e.sliderMin, e.sliderMax, r);
                    }

                  case n.ControlType.Angle:
                    return new d();

                  case n.ControlType.Color:
                    return new h();

                  case n.ControlType.Point2D:
                    return new v();

                  case n.ControlType.Point2DExt:
                    return new v(e.decimalType == 100, e.constrained);

                  case n.ControlType.Dropdown:
                    return new g(e.items);

                  case n.ControlType.Comment:
                    return new P(e.comment);

                  case n.ControlType.Media:
                    return new C();

                  default:
                    return null;
                }
            }
            t.createValueDefinitionFromControl = x;
            function I(e, t) {
                return e.name === "Speed" && ((t === null || t === void 0 ? void 0 : t.name) === "Animation In" || (t === null || t === void 0 ? void 0 : t.name) === "Animation Out") || /Opacity$/.test(e.name);
            }
        },
        5526: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.getPropertyTreeIntersection = t.findPropertyTreeNode = t.filterPropertyTree = void 0;
            var u = r(5802);
            var o = r(9860);
            function s(e, t) {
                if (!t(e)) return null;
                var r = new u.PropertyTreeNode(e.type, e.name, e.property);
                for (var n = 0, o = e.children; n < o.length; n++) {
                    var i = o[n];
                    var a = s(i, t);
                    if (a) r.children.push(a);
                }
                return r;
            }
            t.filterPropertyTree = s;
            function a(e, t) {
                if (t(e)) return e;
                for (var r = 0, n = e.children; r < n.length; r++) {
                    var o = n[r];
                    var i = a(o, t);
                    if (i != null) return i;
                }
                return null;
            }
            t.findPropertyTreeNode = a;
            function l(e, t) {
                var r = c(e, t);
                if (r == null) return null;
                for (var n = 0, o = e.children; n < o.length; n++) {
                    var i = o[n];
                    var a = t.findChildByName(i.name);
                    if (a) {
                        var u = l(a, i);
                        if (u) r.children.push(u);
                    }
                }
                return r;
            }
            t.getPropertyTreeIntersection = l;
            function c(e, t) {
                if (e.type === u.PropertyTreeNodeType.Property && t.type === e.type) {
                    if (e.property == null || t.property == null) return null;
                    var r = o.AggregateProperty.fromProperty(e.property);
                    if (!r.addProperty(t.property)) return null;
                    return new u.PropertyTreeNode(e.type, e.name, r);
                }
                if ((e.type === u.PropertyTreeNodeType.Group || e.type === u.PropertyTreeNodeType.TextPropertiesGroup) && t.type === e.type) {
                    var n = new u.PropertyTreeNode(e.type, e.name);
                    if (e.property != null && t.property != null) {
                        var r = o.AggregateProperty.fromProperty(e.property);
                        if (!r.addProperty(t.property)) return n;
                        n.property = r;
                    }
                    return n;
                }
                if (t.type === e.type) {
                    return new u.PropertyTreeNode(e.type, e.name);
                }
                return null;
            }
        },
        5802: function(e, t, r) {
            "use strict";
            var o = r(9185);
            t.__esModule = true;
            t.serializeNodeType = t.PropertyTreeNode = t.PropertyTreeNodeType = void 0;
            var i = r(9388);
            var n;
            (function(e) {
                e[e["Root"] = 0] = "Root";
                e[e["Section"] = 1] = "Section";
                e[e["Group"] = 2] = "Group";
                e[e["Property"] = 3] = "Property";
                e[e["PresetGroup"] = 4] = "PresetGroup";
                e[e["TextPropertiesGroup"] = 5] = "TextPropertiesGroup";
                e[e["ColorGroup"] = 6] = "ColorGroup";
                e[e["CaptionGroup"] = 7] = "CaptionGroup";
            })(n || (t.PropertyTreeNodeType = n = {}));
            var a = function() {
                function r(e, t, r) {
                    this.children = [];
                    this.type = e;
                    this.name = t;
                    this.property = r;
                }
                r.createRootNode = function() {
                    return new r(n.Root, "");
                };
                r.createSectionNode = function(e) {
                    return new r(n.Section, e);
                };
                r.createGroupNode = function(e) {
                    return new r(n.Group, e);
                };
                r.createTextPropertiesGroupNode = function(e, t) {
                    return new r(n.TextPropertiesGroup, e, t);
                };
                r.createColorGroupNode = function(e) {
                    return new r(n.ColorGroup, e);
                };
                r.createCaptionGroupNode = function(e) {
                    return new r(n.CaptionGroup, e);
                };
                r.createPropertyNode = function(e) {
                    return new r(n.Property, e.name, e);
                };
                r.prototype.isEmpty = function() {
                    return this.children.length === 0;
                };
                r.prototype.addChild = function(e) {
                    this.children.push(e);
                };
                r.prototype.insertChild = function(e, t) {
                    this.children.splice(t, 0, e);
                };
                r.prototype.removeChild = function(e) {
                    for (var t = 0; t < this.children.length; t++) {
                        if (this.children[t] === e) {
                            this.children.splice(t, 1);
                            return;
                        }
                    }
                };
                r.prototype.getPropertyValues = function(e) {
                    if (this.property) {
                        e[this.property.id] = this.property.getValue();
                    }
                    for (var t = 0, r = this.children; t < r.length; t++) {
                        var n = r[t];
                        n.getPropertyValues(e);
                    }
                };
                r.prototype.findPropertyById = function(e) {
                    var t;
                    if (((t = this.property) === null || t === void 0 ? void 0 : t.id) == e) {
                        return this.property;
                    }
                    for (var r = 0, n = this.children; r < n.length; r++) {
                        var o = n[r];
                        var i = o.findPropertyById(e);
                        if (i) return i;
                    }
                    return null;
                };
                r.prototype.findChildByName = function(e) {
                    for (var t = 0, r = this.children; t < r.length; t++) {
                        var n = r[t];
                        if (n.name == e) {
                            return n;
                        }
                    }
                    return null;
                };
                r.prototype.findChildrenByType = function(e) {
                    var t = [];
                    for (var r = 0, n = this.children; r < n.length; r++) {
                        var o = n[r];
                        if (o.type == e) {
                            t.push(o);
                        }
                    }
                    return t;
                };
                r.prototype.initializePropertyValues = function() {
                    var t = this;
                    var e, r;
                    var n = (r = (e = this.property) === null || e === void 0 ? void 0 : e.initializeValue()) !== null && r !== void 0 ? r : o.resolve();
                    return n.then(function() {
                        var e = (0, i.map)(t.children, function(e) {
                            return e.initializePropertyValues();
                        });
                        return o.all(e);
                    }).then(function() {});
                };
                r.prototype.updatePropertyValues = function() {
                    var t = this;
                    var e, r;
                    var n = (r = (e = this.property) === null || e === void 0 ? void 0 : e.updateValue()) !== null && r !== void 0 ? r : o.resolve();
                    return n.then(function() {
                        var e = (0, i.map)(t.children, function(e) {
                            return e.updatePropertyValues();
                        });
                        return o.all(e);
                    }).then(function() {});
                };
                r.prototype.wantsRevealEditTab = function() {
                    var e;
                    if ((e = this.property) === null || e === void 0 ? void 0 : e.wantsRevealEditTab()) return true;
                    for (var t = 0, r = this.children; t < r.length; t++) {
                        var n = r[t];
                        if (n.wantsRevealEditTab()) return true;
                    }
                    return false;
                };
                r.prototype.serialize = function() {
                    var e = {
                        type: u(this.type),
                        name: this.name
                    };
                    if (this.property) {
                        e.property = this.property.serialize();
                    }
                    if (this.children.length > 0) {
                        e.children = [];
                        for (var t = 0, r = this.children; t < r.length; t++) {
                            var n = r[t];
                            e.children.push(n.serialize());
                        }
                    }
                    return e;
                };
                return r;
            }();
            t.PropertyTreeNode = a;
            function u(e) {
                switch (e) {
                  case n.Root:
                    return "root";

                  case n.Section:
                    return "section";

                  case n.Group:
                    return "group";

                  case n.Property:
                    return "property";

                  case n.PresetGroup:
                    return "preset";

                  case n.TextPropertiesGroup:
                    return "text_properties_group";

                  case n.ColorGroup:
                    return "color_group";

                  case n.CaptionGroup:
                    return "caption_group";

                  default:
                    throw new Error("Unknown node type");
                }
            }
            t.serializeNodeType = u;
        },
        3721: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.emptyPaletteCollection = void 0;
            t.emptyPaletteCollection = {
                user: [],
                product: [],
                similar: []
            };
        },
        7521: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.SelectionEditor = void 0;
            var r = function() {
                function e(e, t, r) {
                    if (r === void 0) {
                        r = null;
                    }
                    this.state = e;
                    this.propertyTree = t;
                    this.singleEditor = r;
                }
                e.prototype.serialize = function() {
                    var e;
                    return {
                        numSelectedLayers: this.state.numSelectedItems,
                        selectedLayerName: (e = this.singleEditor) === null || e === void 0 ? void 0 : e.getItemName(),
                        soundApplyOptions: this.state.soundApplyOptions,
                        captionsApplyOptions: this.state.captionsApplyOptions,
                        propertyTree: this.propertyTree.serialize(),
                        wantsRevealEditTab: this.propertyTree.wantsRevealEditTab(),
                        activeCompSize: this.state.activeFrameSize
                    };
                };
                e.prototype.initialize = function() {
                    return this.propertyTree.initializePropertyValues();
                };
                e.prototype.update = function() {
                    var e;
                    (e = this.singleEditor) === null || e === void 0 ? void 0 : e.updateItemName();
                    return this.propertyTree.updatePropertyValues();
                };
                e.prototype.getPropertyTree = function() {
                    return this.propertyTree;
                };
                e.prototype.getSingleEditor = function() {
                    return this.singleEditor;
                };
                return e;
            }();
            t.SelectionEditor = r;
        },
        1115: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.SingleItemEditor = void 0;
            var r = function() {
                function e(e, t) {
                    this.itemName = "";
                    this.events = e;
                    this.compItem = t;
                    this.itemName = t.getName();
                }
                e.prototype.getItemName = function() {
                    return this.itemName;
                };
                e.prototype.updateItemName = function() {
                    var e = this.compItem.getName();
                    if (e == this.itemName) return;
                    this.itemName = e;
                    this.events.notifyEditorReplaced();
                };
                e.prototype.getSourceIdentifier = function() {
                    return this.compItem.getSourceIdentifier();
                };
                return e;
            }();
            t.SingleItemEditor = r;
        },
        6373: function(e, t, r) {
            "use strict";
            var c = r(9185);
            t.__esModule = true;
            t.TreePresetCollection = t.TreePreset = void 0;
            var i = r(5521);
            var l = r(5802);
            var n = r(8736);
            var o = r(2037);
            var a = r(951);
            var u = function() {
                function o(e, t, r, n) {
                    this.id = e;
                    this.name = t;
                    this.mogrtName = r;
                    this.serializedTree = n;
                }
                o.createFromTree = function(e, t, r) {
                    var n = p(e);
                    if (n == null) throw new Error("Tree does not contain any serializable nodes");
                    return new o((0, i.nanoid)(), t, r, n);
                };
                o.prototype.getId = function() {
                    return this.id;
                };
                o.prototype.getName = function() {
                    return this.name;
                };
                o.prototype.getMogrtName = function() {
                    return this.mogrtName;
                };
                o.prototype.getSerializedTree = function() {
                    return this.serializedTree;
                };
                o.prototype.matchTree = function(e) {
                    return v(e, this.serializedTree);
                };
                o.prototype.applyToTree = function(e) {
                    return f(e, this.serializedTree);
                };
                return o;
            }();
            t.TreePreset = u;
            var s = function() {
                function c(e, t) {
                    this.presets = [];
                    this.matching = null;
                    this.presets = e;
                    this.matching = t;
                }
                c.createForTree = function(e, t, r) {
                    var n = p(t);
                    var o = [];
                    var i = null;
                    if (n != null) {
                        for (var a = 0, u = e; a < u.length; a++) {
                            var s = u[a];
                            var l = s.matchTree(n);
                            if (l.structure) {
                                o.push(s);
                                if (l.values && i == null) {
                                    i = s;
                                }
                            }
                        }
                    }
                    return new c(o, i);
                };
                c.prototype.getCompatiblePresets = function() {
                    return this.presets;
                };
                c.prototype.getMatchingPreset = function() {
                    return this.matching;
                };
                c.prototype.getPresetById = function(e) {
                    for (var t = 0, r = this.presets; t < r.length; t++) {
                        var n = r[t];
                        if (n.getId() == e) return n;
                    }
                    return null;
                };
                return c;
            }();
            t.TreePresetCollection = s;
            function p(e) {
                var t;
                var r = [];
                var n = {
                    name: e.name,
                    type: (0, l.serializeNodeType)(e.type)
                };
                if ((t = e.property) === null || t === void 0 ? void 0 : t.shouldIncludeInPreset()) {
                    var o = e.property.getValue();
                    if (o != null) {
                        n.valDef = e.property.getValueDefinition().getName();
                        n.value = o;
                    }
                }
                for (var i = 0, a = e.children; i < a.length; i++) {
                    var u = a[i];
                    var s = p(u);
                    if (s == null) continue;
                    r.push(s);
                    n.children = r;
                }
                if (n.value == null && r.length === 0) {
                    return null;
                }
                return n;
            }
            function v(e, t) {
                var r, n, o, i;
                var a = {
                    structure: true,
                    values: true
                };
                if (e.type !== t.type) a.structure = false;
                if (e.name !== t.name) a.structure = false;
                if (e.valDef !== t.valDef) a.structure = false;
                if (((r = e.children) === null || r === void 0 ? void 0 : r.length) !== ((n = t.children) === null || n === void 0 ? void 0 : n.length)) a.structure = false;
                if (!g(e, t)) a.values = false;
                if (!a.structure) return a;
                for (var u = 0, s = (o = e.children) !== null && o !== void 0 ? o : []; u < s.length; u++) {
                    var l = s[u];
                    var c = {
                        structure: false,
                        values: false
                    };
                    for (var p = 0, f = (i = t.children) !== null && i !== void 0 ? i : []; p < f.length; p++) {
                        var d = f[p];
                        var h = v(l, d);
                        if (h.structure) {
                            c = h;
                            break;
                        }
                    }
                    a.structure = a.structure && c.structure;
                    a.values = a.values && c.values;
                }
                return a;
            }
            function g(e, t) {
                if (e.valDef !== t.valDef) return false;
                switch (e.valDef) {
                  case "Angle":
                  case "Slider":
                    return (0, n.isNumberClose)(e.value, t.value);

                  case "Color":
                    return (0, o.isColorValueEqual)(e.value, t.value);

                  case "Point":
                    return (0, a.isPointValueEqual)(e.value, t.value);

                  default:
                    return e.value === t.value;
                }
            }
            function f(e, t) {
                var r;
                var n = (r = e.property) === null || r === void 0 ? void 0 : r.getValue();
                var o = c.resolve();
                if (e.property != null && t.value != null && n != t.value) {
                    o = e.property.setValue(t.value, false);
                }
                if (t.children == null) {
                    return o;
                }
                var i = [ o ];
                for (var a = 0, u = e.children; a < u.length; a++) {
                    var s = u[a];
                    var l = d(t.children, s);
                    if (l == null) continue;
                    i.push(f(s, l));
                }
                return c.all(i).then(function() {});
            }
            function d(e, t) {
                var r;
                var n = (0, l.serializeNodeType)(t.type);
                var o = (r = t.property) === null || r === void 0 ? void 0 : r.getValueDefinition().getName();
                for (var i = 0, a = e; i < a.length; i++) {
                    var u = a[i];
                    if (t.name === u.name && n === u.type && (u.valDef == null || o === u.valDef)) {
                        return u;
                    }
                }
                return null;
            }
        },
        4425: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.parseClipLabels = t.isClipLocationEqual = t.ClipType = void 0;
            var r;
            (function(e) {
                e[e["Video"] = 1] = "Video";
                e[e["Audio"] = 2] = "Audio";
            })(r || (t.ClipType = r = {}));
            function n(e, t) {
                return e.trackIndex === t.trackIndex && e.clipIndex === t.clipIndex && e.type === t.type;
            }
            t.isClipLocationEqual = n;
            function o(e) {
                var t = {};
                var r = /\s*(\[\w+])\s*/g;
                var n;
                while ((n = r.exec(e)) != null) {
                    var o = n[1].toLowerCase();
                    switch (o) {
                      case "[fit]":
                        t.fitToFrame = true;
                        break;

                      case "[fill]":
                        t.fillFrame = true;
                        break;
                    }
                }
                e = e.replace(r, "");
                return [ t, e ];
            }
            t.parseClipLabels = o;
        },
        9388: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.find = t.filter = t.some = t.every = t.reduce = t.map = t.isNumberArray = t.isNumberOrNullArray = t.isArray = void 0;
            function r(e) {
                return e != null && typeof e === "object" && "length" in e;
            }
            t.isArray = r;
            function n(e) {
                return r(e) && u(e, function(e) {
                    return typeof e === "number" || e === null;
                });
            }
            t.isNumberOrNullArray = n;
            function o(e) {
                return r(e) && u(e, function(e) {
                    return typeof e === "number";
                });
            }
            t.isNumberArray = o;
            function i(e, t) {
                var r = [];
                for (var n = 0; n < e.length; n++) {
                    r.push(t(e[n], n));
                }
                return r;
            }
            t.map = i;
            function a(e, t, r) {
                var n = r;
                for (var o = 0; o < e.length; o++) {
                    n = t(n, e[o], o);
                }
                return n;
            }
            t.reduce = a;
            function u(e, t) {
                for (var r = 0; r < e.length; r++) {
                    if (!t(e[r], r)) {
                        return false;
                    }
                }
                return true;
            }
            t.every = u;
            function s(e, t) {
                for (var r = 0; r < e.length; r++) {
                    if (t(e[r], r)) {
                        return true;
                    }
                }
                return false;
            }
            t.some = s;
            function l(e, t) {
                var r = [];
                for (var n = 0; n < e.length; n++) {
                    if (t(e[n], n)) {
                        r.push(e[n]);
                    }
                }
                return r;
            }
            t.filter = l;
            function c(e, t) {
                for (var r = 0; r < e.length; r++) {
                    if (t(e[r], r)) {
                        return e[r];
                    }
                }
            }
            t.find = c;
        },
        7750: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.atob = t.btoa = void 0;
            function r(e) {
                var t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
                var r = e;
                var n = "";
                for (var o = 0, i = void 0, a = 0, u = t; r.charAt(a | 0) || (u = "=", 
                a % 1); n += u.charAt(63 & o >> 8 - a % 1 * 8)) {
                    i = r.charCodeAt(a += 3 / 4);
                    if (i > 255) {
                        throw new Error("btoa() failed: The string to be encoded contains characters outside of the Latin1 range.");
                    }
                    o = o << 8 | i;
                }
                return n;
            }
            t.btoa = r;
            function n(e) {
                var t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
                var r = e.replace(/[=]+$/, "");
                var n = "";
                if (r.length % 4 == 1) {
                    throw new Error("atob() failed: The string to be decoded is not correctly encoded.");
                }
                for (var o = 0, i = 0, a = void 0, u = 0; a = r.charAt(u++); ~a && (i = o % 4 ? i * 64 + a : a, 
                o++ % 4) ? n += String.fromCharCode(255 & i >> (-2 * o & 6)) : 0) {
                    a = t.indexOf(a);
                }
                return n;
            }
            t.atob = n;
        },
        2037: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.isColorValueEqual = t.isColorValue = t.colorToHexString = t.hexStringToColor = void 0;
            var n = r(9388);
            var o = r(8736);
            function i(e) {
                if (e.length != 6) {
                    throw new Error("Invalid color hex string");
                }
                var t = parseInt(e.slice(0, 2), 16) / 255;
                var r = parseInt(e.slice(2, 4), 16) / 255;
                var n = parseInt(e.slice(4, 6), 16) / 255;
                return [ t, r, n ];
            }
            t.hexStringToColor = i;
            function a(e) {
                var t = "#";
                for (var r = 0; r < e.length; r++) {
                    var n = Math.round(e[r] * 255);
                    var o = n.toString(16);
                    t += o.length == 1 ? "0" + o : o;
                }
                return t;
            }
            t.colorToHexString = a;
            function u(e) {
                if (!(0, n.isArray)(e)) return false;
                if (e.length !== 3) return false;
                for (var t = 0; t < e.length; t++) {
                    var r = e[t];
                    if (typeof r !== "number") return false;
                    if (r < 0 || r > 1) return false;
                }
                return true;
            }
            t.isColorValue = u;
            function s(e, t) {
                for (var r = 0; r < e.length; r++) {
                    if (!(0, o.isNumberClose)(e[r], t[r], 1e-5)) return false;
                }
                return true;
            }
            t.isColorValueEqual = s;
        },
        4512: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.matchWildcardPattern = void 0;
            function r(e, t) {
                var r = "^" + e.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$";
                var n = new RegExp(r);
                return n.test(t);
            }
            t.matchWildcardPattern = r;
        },
        8736: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.isNumberClose = void 0;
            function r(e, t, r) {
                if (r === void 0) {
                    r = 1e-6;
                }
                return Math.abs(e - t) < r;
            }
            t.isNumberClose = r;
        },
        951: function(e, t, r) {
            "use strict";
            t.__esModule = true;
            t.isPointValueEqual = void 0;
            var n = r(8736);
            function o(e, t) {
                if (e.length !== t.length) return false;
                for (var r = 0; r < e.length; r++) {
                    if (!(0, n.isNumberClose)(e[r], t[r])) return false;
                }
                return true;
            }
            t.isPointValueEqual = o;
        },
        5897: function(e, t) {
            "use strict";
            t.__esModule = true;
            t.Set = void 0;
            var r = function() {
                function e() {
                    this.items = [];
                }
                e.prototype.add = function(e) {
                    if (!this.has(e)) {
                        this.items.push(e);
                    }
                };
                e.prototype.has = function(e) {
                    for (var t = 0, r = this.items; t < r.length; t++) {
                        var n = r[t];
                        if (n === e) return true;
                    }
                    return false;
                };
                e.prototype["delete"] = function(e) {
                    for (var t = 0; t < this.items.length; t++) {
                        var r = this.items[t];
                        if (r === e) {
                            this.items.splice(t, 1);
                            return;
                        }
                    }
                };
                e.prototype.values = function() {
                    return this.items;
                };
                return e;
            }();
            t.Set = r;
        }
    };
    var __webpack_module_cache__ = {};
    function __webpack_require__(e) {
        var t = __webpack_module_cache__[e];
        if (t !== undefined) {
            return t.exports;
        }
        var r = __webpack_module_cache__[e] = {
            exports: {}
        };
        __webpack_modules__[e].call(r.exports, r, r.exports, __webpack_require__);
        return r.exports;
    }
    var __webpack_exports__ = {};
    var bootstrap = __webpack_require__(9091);
    var plugin = __webpack_require__(1091);
    bootstrap.registerPlugin("sc_plugin", function() {
        return new plugin.BrowserPlugin();
    });
})();