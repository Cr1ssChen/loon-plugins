// 上游模块署名 codex，维护仓库 s20210117/module-mihomo。
// 上游脚本 https://github.com/s20210117/module-mihomo/blob/fc7b17efb72f1fdced2c6519e015b08d258c7fed/reddit/reddit-adblock.js
// 广告字段参考 srcreigh https://gist.github.com/srcreigh/2bc8687aace702698d4b8b0b51637bc5

// Reddit GraphQL 广告结构参考：
// https://gist.github.com/srcreigh/2bc8687aace702698d4b8b0b51637bc5
(function () {
    "use strict";

    var debug = !(typeof $argument === "string" && /(?:^|&)debug=false(?:&|$)/i.test($argument));
    var removed = 0, comments = 0, feeds = 0, result = {}, reason = "", multipart = false, partCount = 0;

    function object(value) {
        return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    // 客户端独立执行各脚本；三个 JSON 过滤器内置相同的 ES5 数字保护逻辑。
    function losslessJSON(text, parts) {
        var prefix = "__mihomo_json_number_", originals = Object.create(null), count = 0;
        // 字符串也可能用 Unicode 转义拼出标记，选前先解码这些 ASCII 字符。
        var decoded = text.replace(/\\u([0-9a-f]{4})/gi, function (_, hex) {
            return String.fromCharCode(parseInt(hex, 16));
        });
        while (decoded.indexOf(prefix) !== -1) prefix += "_";
        // 只保护值位置的数字，跳过字符串和非法数字键，仍由 JSON.parse 校验语法。
        function parse(value) {
            var protectedText = value.replace(/"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?=[ \t\r\n]*(?:[,}\]]|$))/g, function (token) {
                if (token.charAt(0) === '"' || Math.abs(Number(token)) <= 9007199254740991) return token;
                var marker = prefix + count++;
                originals[marker] = token;
                return '"' + marker + '"';
            });
            return JSON.parse(protectedText);
        }
        var markers = new RegExp('"' + prefix + '[0-9]+"', "g");
        return {
            value: parts ? parts.map(parse) : parse(text),
            number: function (value) {
                return typeof value === "string" && Object.prototype.hasOwnProperty.call(originals, value) ? originals[value] : value;
            },
            stringify: function (value) {
                return JSON.stringify(value).replace(markers, function (token) {
                    return originals[token.slice(1, -1)];
                });
            }
        };
    }

    function header(headers, name) {
        if (!headers || typeof headers !== "object") return "";
        var keys = Object.keys(headers);
        for (var i = 0; i < keys.length; i++) {
            if (keys[i].toLowerCase() === name) return String(headers[keys[i]] || "");
        }
        return "";
    }

    function multipartTexts(text, type) {
        var match = /(?:^|;)\s*boundary\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;\s]+))/i.exec(type);
        if (!match) throw new Error("Missing multipart boundary");
        var boundary = match[1] !== undefined ? match[1].replace(/\\(.)/g, "$1") : match[2];
        if (!boundary || boundary.length > 70 || /[^\x20-\x7e]/.test(boundary)) throw new Error("Invalid multipart boundary");
        var escaped = boundary.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
        var delimiter = new RegExp("(^|\\r?\\n)--" + escaped + "(--)?[ \\t]*(?=\\r?\\n|$)", "g");
        var start = -1, closed = false, parts = [];
        while ((match = delimiter.exec(text))) {
            if (start >= 0) {
                var part = text.slice(start, match.index);
                var separator = /\r?\n\r?\n/.exec(part);
                if (!separator) throw new Error("Missing multipart headers");
                var headers = part.slice(0, separator.index);
                var media = /(?:^|\r?\n)content-type\s*:\s*([^\r\n]+)/i.exec(headers);
                if (media && !/^application\/(?:json|graphql-response\+json)(?:\s*;|$)/i.test(media[1].trim())) {
                    throw new Error("Unsupported multipart content type");
                }
                var transfer = /(?:^|\r?\n)content-transfer-encoding\s*:\s*([^\r\n]+)/i.exec(headers);
                if (transfer && !/^(?:binary|7bit|8bit)$/i.test(transfer[1].trim())) throw new Error("Encoded multipart part");
                parts.push(part.slice(separator.index + separator[0].length).trim());
                if (parts.length > 128) throw new Error("Too many multipart parts");
            }
            if (match[2]) { closed = true; break; }
            start = delimiter.lastIndex;
            if (text.slice(start, start + 2) === "\r\n") start += 2;
            else if (text.charAt(start) === "\n") start++;
        }
        if (!closed || !parts.length) throw new Error("Incomplete multipart response");
        return parts;
    }

    // requires-body 已缓冲完整响应；先合并 defer/stream，再删广告，
    // 避免首段删掉 edge 后，后续补丁仍按旧下标修改正常帖子。
    function mergeGraphQL(parts) {
        var output = {}, pending = Object.create(null), open = 0, lastHasNext = false;
        var own = Object.prototype.hasOwnProperty;
        function put(target, key, value) {
            Object.defineProperty(target, key, { value: value, enumerable: true, configurable: true, writable: true });
        }
        function merge(target, value) {
            Object.keys(value).forEach(function (key) {
                if (own.call(target, key) && object(target[key]) && object(value[key])) merge(target[key], value[key]);
                else put(target, key, value[key]);
            });
        }
        function path(value) {
            if (!Array.isArray(value) || value.length > 64) throw new Error("Invalid patch path");
            value.forEach(function (key) {
                if (typeof key === "number" && key >= 0 && key <= 100000 && key % 1 === 0) return;
                if (typeof key !== "string" || !key || key === "__proto__" || key === "prototype" || key === "constructor") {
                    throw new Error("Invalid patch path segment");
                }
            });
            return value;
        }
        function at(parts) {
            var target = output.data;
            parts.forEach(function (key) {
                if (target === null || typeof target !== "object" || !own.call(target, key)) throw new Error("Missing patch parent");
                target = target[key];
            });
            return target;
        }
        function errors(value) {
            if (!Array.isArray(value)) throw new Error("Invalid GraphQL errors");
            output.errors = (output.errors || []).concat(value);
        }
        function patch(entry) {
            if (!object(entry)) throw new Error("Invalid GraphQL patch");
            var targetPath;
            if (own.call(entry, "path")) targetPath = path(entry.path);
            else if (typeof entry.id === "string" && own.call(pending, entry.id)) {
                targetPath = pending[entry.id].path.concat(own.call(entry, "subPath") ? path(entry.subPath) : []);
            } else throw new Error("Unknown GraphQL patch");
            if (own.call(entry, "data")) {
                if (!targetPath.length) {
                    if (object(output.data) && object(entry.data)) merge(output.data, entry.data);
                    else output.data = entry.data;
                } else {
                    var parent = at(targetPath.slice(0, -1)), key = targetPath[targetPath.length - 1];
                    if (!parent || typeof parent !== "object") throw new Error("Invalid patch parent");
                    if (own.call(parent, key) && object(parent[key]) && object(entry.data)) merge(parent[key], entry.data);
                    else put(parent, key, entry.data);
                }
            } else if (own.call(entry, "items")) {
                if (!Array.isArray(entry.items)) throw new Error("Invalid streamed items");
                var index = targetPath[targetPath.length - 1];
                var array = typeof index === "number" ? at(targetPath.slice(0, -1)) : at(targetPath);
                if (!Array.isArray(array)) throw new Error("Missing streamed array");
                if (typeof index !== "number") index = array.length;
                if (index > array.length) throw new Error("Incomplete streamed array");
                entry.items.forEach(function (item, offset) { array[index + offset] = item; });
            } else if (!own.call(entry, "errors")) throw new Error("Empty GraphQL patch");
            if (own.call(entry, "errors")) errors(entry.errors);
            if (own.call(entry, "extensions")) {
                if (!object(entry.extensions)) throw new Error("Invalid GraphQL extensions");
                if (!output.extensions) output.extensions = {};
                merge(output.extensions, entry.extensions);
            }
        }
        parts.forEach(function (part) {
            if (!object(part)) throw new Error("Unsupported multipart envelope");
            Object.keys(part).forEach(function (key) {
                if (["data", "errors", "extensions", "hasNext", "pending", "incremental", "completed", "path", "items", "label"].indexOf(key) < 0) {
                    throw new Error("Unknown multipart envelope field");
                }
            });
            if (own.call(part, "pending")) {
                if (!Array.isArray(part.pending)) throw new Error("Invalid pending patches");
                part.pending.forEach(function (item) {
                    if (!object(item) || typeof item.id !== "string" || own.call(pending, item.id)) throw new Error("Invalid pending patch");
                    pending[item.id] = { path: path(item.path), completed: false };
                    open++;
                });
            }
            if (own.call(part, "path")) patch(part);
            else {
                if (own.call(part, "items")) throw new Error("Missing streamed path");
                if (own.call(part, "data")) {
                    if (part.data !== null && !object(part.data)) throw new Error("Invalid GraphQL data");
                    if (object(output.data) && object(part.data)) merge(output.data, part.data);
                    else output.data = part.data;
                }
                if (own.call(part, "errors")) errors(part.errors);
                if (own.call(part, "extensions")) {
                    if (!object(part.extensions)) throw new Error("Invalid GraphQL extensions");
                    if (!output.extensions) output.extensions = {};
                    merge(output.extensions, part.extensions);
                }
            }
            if (own.call(part, "incremental")) {
                if (!Array.isArray(part.incremental)) throw new Error("Invalid incremental patches");
                part.incremental.forEach(patch);
            }
            if (own.call(part, "completed")) {
                if (!Array.isArray(part.completed)) throw new Error("Invalid completed patches");
                part.completed.forEach(function (item) {
                    if (!object(item) || typeof item.id !== "string" || !own.call(pending, item.id) || pending[item.id].completed) {
                        throw new Error("Unknown completed patch");
                    }
                    pending[item.id].completed = true;
                    open--;
                    if (own.call(item, "errors")) errors(item.errors);
                });
            }
            if (own.call(part, "hasNext")) {
                if (typeof part.hasNext !== "boolean") throw new Error("Invalid hasNext");
                lastHasNext = part.hasNext;
            }
        });
        if (lastHasNext || open || (!own.call(output, "data") && !own.call(output, "errors"))) throw new Error("Incomplete GraphQL response");
        return output;
    }

    function jsonHeaders(headers) {
        var result = {};
        Object.keys(headers || {}).forEach(function (key) {
            if (["content-type", "content-encoding", "content-length", "transfer-encoding"].indexOf(key.toLowerCase()) < 0) {
                Object.defineProperty(result, key, { value: headers[key], enumerable: true });
            }
        });
        result["Content-Type"] = "application/json; charset=utf-8";
        return result;
    }

    function advert(edge) {
        if (!object(edge) || !object(edge.node)) return false;
        var node = edge.node;
        if (node.__typename === "AdPost") return true;
        return Array.isArray(node.cells) && node.cells.some(function (cell) {
            return object(cell) && cell.__typename === "AdMetadataCell";
        });
    }

    function clean(envelope) {
        if (!object(envelope) || !object(envelope.data)) return;
        var data = envelope.data;
        ["homeV3", "subredditV3", "popularV3", "newsV3", "home"].forEach(function (key) {
            var feed = data[key];
            if (!object(feed) || !object(feed.elements) || !Array.isArray(feed.elements.edges)) return;
            feeds++;
            var before = feed.elements.edges;
            var after = before.filter(function (edge) { return !advert(edge); });
            if (after.length !== before.length) {
                removed += before.length - after.length;
                feed.elements.edges = after;
            }
        });
        var post = data.postInfoById;
        var ads = object(post) && post.pdpCommentsAds;
        if (object(ads) && Array.isArray(ads.adPosts) && ads.adPosts.length) {
            comments += ads.adPosts.length;
            ads.adPosts = [];
        }
    }

    try {
        var request = typeof $request === "object" && $request ? $request : {};
        var response = typeof $response === "object" && $response ? $response : {};
        var status = Number(response.statusCode || response.status || 0);
        if (!/^https:\/\/gql(?:-fed)?\.reddit\.com(?::443)?\/(?:\?[^#]*)?$/i.test(request.url || "")) {
            reason = "接口不在处理范围";
        } else if (status && (status < 200 || status >= 300)) {
            reason = "HTTP " + status + "，保留原响应";
        } else if (typeof response.body !== "string" || !response.body) {
            reason = "没有响应正文";
        } else {
            var type = header(response.headers, "content-type");
            multipart = /^\s*multipart\/mixed(?:\s*;|$)/i.test(type);
            var parts = multipart ? multipartTexts(response.body, type) : null;
            partCount = parts ? parts.length : 0;
            var json = losslessJSON(response.body, parts);
            var body = multipart ? mergeGraphQL(json.value) : json.value;
            if (Array.isArray(body)) body.forEach(clean);
            else clean(body);
            if (removed || comments) {
                result = { body: json.stringify(body) };
                if (multipart) result.headers = jsonHeaders(response.headers);
            }
            else reason = feeds ? "未发现明确广告" : "未命中已知广告结构";
        }
    } catch (error) {
        result = {};
        removed = comments = 0;
        reason = multipart ? "多段响应未能安全合并，保留原响应" : "解析异常，保留原响应";
    }
    if (debug) {
        try {
            console.log("[Reddit去广告 1.0.2] 信息流 " + removed + " 条，评论区 " + comments + " 条" +
                (multipart ? " | multipart " + partCount + " 段" : "") +
                (reason ? " | " + reason : ""));
        } catch (error) {}
    }
    $done(result);
})();
