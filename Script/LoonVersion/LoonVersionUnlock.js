/**
 * LoonVersionUnlock.js
 *
 * 用途：拦截 GitHub Raw 上的 .lpx / .plugin 响应，删除其中的 #!loon_version 最低版本限制行。
 * 兼容：Loon 旧版 Script 语法（http-response + requires-body=true），
 *       不使用新版 Script 语法（3.5.1(983)+）与 Build 988+ 才有的 API。
 *
 * 设计约束：
 *   - 只处理白名单域名（GitHub Raw、kelee.one 及其子域）上的 .lpx / .plugin，
 *     不碰普通 JS 与其他站点；
 *   - 只删除 #!loon_version 整行，其余内容（含 #!source）原样保留；
 *   - 明文插件才处理：加密插件 / 二进制内容不做任何修改；
 *   - 无匹配字段、正文为空、脚本异常，一律放行原始响应。
 */

(function () {
    var TAG = "[VersionUnlock]";
    var finished = false;

    function log(msg) {
        try {
            console.log(TAG + " " + msg);
        } catch (e) {}
    }

    function finish(result) {
        if (finished) {
            return;
        }
        finished = true;
        $done(result || {});
    }

    try {
        var url = ($request && $request.url) || "";
        var body = $response && $response.body;

        // 1) 目标 URL：白名单域名下的 .lpx / .plugin。
        //    插件规则里已经限定了范围，这里再兜一层，避免日后放宽规则时误伤。
        var bareUrl = url.split("#")[0];
        var pathOnly = bareUrl.split("?")[0].toLowerCase();
        var hostMatch = /^https:\/\/([^\/?#]+)/i.exec(bareUrl);
        var host = hostMatch ? hostMatch[1].toLowerCase().replace(/:\d+$/, "") : "";
        var isGithubRaw = host === "raw.githubusercontent.com";
        var isKeleeOne = host === "kelee.one" || /\.kelee\.one$/.test(host);
        var isPluginFile = /\.(lpx|plugin)$/.test(pathOnly);
        if (!(isGithubRaw || isKeleeOne) || !isPluginFile) {
            log("SKIP: Not an allowed plugin host: " + url);
            return finish();
        }

        // 2) 正文必须是字符串（binary-body-mode=true 时是 Uint8Array）。
        if (typeof body !== "string" || body.length === 0) {
            log("SKIP: Empty or non-string body (" + typeof body + ")");
            return finish();
        }

        // $loon 形如 "iPhone15,2 18.0 3.5.1(1000)"，输出运行时信息方便真机对照日志
        var runtime = "";
        try {
            runtime = typeof $loon === "string" ? $loon : String($loon || "");
        } catch (e0) {
            runtime = "";
        }
        log("HIT: " + url + (runtime ? " | " + runtime : ""));

        // 3) 只处理明文插件：插件正文里至少应有一个 [Section] 段头。
        //    加密插件、二进制内容没有段头，直接放行。
        if (!/^[ \t]*\[[A-Za-z][A-Za-z0-9 _-]*\]/m.test(body)) {
            log("SKIP: Not a plaintext plugin (no [Section] found)");
            return finish();
        }

        // 4) 匹配 #!loon_version 整行：
        //    允许 BOM、行首空格、字段名大小写差异、= 两侧空格、LF 与 CRLF。
        var fieldRe = /^[\uFEFF \t]*#![ \t]*loon_version[ \t]*=[^\r\n]*(?:\r?\n|$)/gim;
        var matches = body.match(fieldRe);
        if (!matches || matches.length === 0) {
            log("SKIP: No #!loon_version found");
            return finish();
        }

        var cleaned = body.replace(fieldRe, "");
        if (cleaned === body) {
            log("SKIP: Nothing replaced");
            return finish();
        }

        for (var i = 0; i < matches.length; i++) {
            log("REMOVED: " + matches[i].replace(/[\r\n]+$/, "").trim());
        }
        log(
            "OK: " +
                matches.length +
                " line(s) removed, body " +
                body.length +
                " -> " +
                cleaned.length +
                " chars"
        );

        // 只回传 body，由 Loon 重新计算 Content-Length 等响应头。
        return finish({ body: cleaned });
    } catch (e) {
        log("ERROR: " + (e && e.message ? e.message : e));
        return finish();
    }
})();
