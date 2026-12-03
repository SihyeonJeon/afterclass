/**
 * Minimal engine harness (measurement only). The page URL selects the engine:
 *   harness.html?engine=stock   Skulpt 1.2.0 vendored in app/public/vendor/skulpt/
 *   harness.html?engine=fork    trinketapp/skulpt-dist 0.11.1.34 (+ processing.sk and Processing.js)
 * Both engines get the same configuration the Runner uses (python3 flag, Sk.read over the
 * lesson files, Sk.inBrowser = false, inputfun fed from a list) so a difference in result
 * comes from the engine and not from the harness.
 *
 * window.runLesson(files, main, options) resolves with one record:
 *   { result: "finished normally" | "finished with a failure" | "did not finish",
 *     errorType?, message?, output, canvasCount, engine, version }
 */
(function () {
  var params = new URLSearchParams(location.search);
  var engine = params.get("engine") === "fork" ? "fork" : "stock";
  var scripts = engine === "fork"
    ? ["/engine/fork/skulpt.min.js", "/engine/fork/skulpt-stdlib.js",
       "/engine/processing-js/processing.min.js", "/engine/processing-sk/processing-sk-min.js"]
    : ["/engine/stock/skulpt.min.js", "/engine/stock/skulpt-stdlib.js"];

  function load(i) {
    return new Promise(function (resolve, reject) {
      if (i >= scripts.length) return resolve();
      var s = document.createElement("script");
      s.src = scripts[i];
      s.onload = function () { load(i + 1).then(resolve, reject); };
      s.onerror = function () { reject(new Error("could not load " + scripts[i])); };
      document.head.appendChild(s);
    });
  }

  function describe(e) {
    var type = (e && (e.tp$name || (e.constructor && e.constructor.name))) || typeof e;
    var message;
    try {
      if (e && e.args && e.args.v && e.args.v.length > 0 && e.args.v[0] && e.args.v[0].v !== undefined) {
        message = String(e.args.v[0].v);
      } else if (e && e.message) {
        message = String(e.message);
      } else {
        message = String(e);
      }
    } catch (x) { message = "(message unavailable)"; }
    return { errorType: type, message: message.slice(0, 300) };
  }

  window.harnessReady = load(0).then(function () {
    // processing.sk is registered the way Trinket's page registered it: as the module source.
    if (engine === "fork" && typeof ProcessingSk !== "undefined" && Sk.builtinFiles) {
      Sk.builtinFiles.files["src/lib/processing.js"] = "var $builtinmodule = ProcessingSk.main";
    }
    return { engine: engine, version: Sk.version ? JSON.stringify(Sk.version) : "unknown" };
  });

  /** The engine's own presets, so the caller can build a `future` object for chosen language rules. */
  window.enginePresets = function () {
    return window.harnessReady.then(function () { return { python2: Sk.python2, python3: Sk.python3 }; });
  };

  window.runLesson = function (files, main, options) {
    options = options || {};
    var timeoutMs = options.timeoutMs || 15000;
    var inputs = (options.inputs || []).slice();
    var out = "";
    return window.harnessReady.then(function (info) {
      var mainFile = files.filter(function (f) { return f.name === main; })[0];
      var finish;
      var done = new Promise(function (r) { finish = r; });
      var timer = setTimeout(function () {
        finish({ result: "did not finish", output: out });
      }, timeoutMs);

      Sk.configure({
        output: function (t) { out += t; },
        read: function (p) {
          var w = p.replace(/^(\.\/|\/)+/, "");
          for (var i = 0; i < files.length; i++) if (files[i].name === w) return files[i].content;
          if (Sk.builtinFiles && Object.prototype.hasOwnProperty.call(Sk.builtinFiles.files, p)) return Sk.builtinFiles.files[p];
          throw "File not found: '" + p + "'";
        },
        inputfun: function (prompt) { return inputs.length ? inputs.shift() : ""; },
        inputfunTakesPrompt: true,
        __future__: options.future || (options.python2 ? Sk.python2 : Sk.python3),
        yieldLimit: options.yieldLimit === undefined ? 100 : options.yieldLimit,
        execLimit: null
      });
      Sk.inBrowser = false;
      Sk.sense_hat = Sk.sense_hat || {};
      Sk.TurtleGraphics = { target: document.getElementById("turtle") };
      if (!options.noCanvas) Sk.canvas = "processing";
      Sk.lastYield = Date.now();

      var p;
      try {
        p = Sk.misceval.asyncToPromise(function () {
          return Sk.importMainWithBody("<stdin>", false, mainFile.content, true);
        });
      } catch (e) {
        p = Promise.reject(e);
      }
      p.then(function () {
        clearTimeout(timer);
        finish({ result: "finished normally", output: out });
      }, function (e) {
        clearTimeout(timer);
        var d = describe(e);
        finish({ result: "finished with a failure", errorType: d.errorType, message: d.message, output: out });
      });
      return done.then(function (r) {
        r.canvasCount = document.querySelectorAll("canvas").length;
        r.engine = info.engine;
        r.version = info.version;
        return r;
      });
    });
  };
})();
