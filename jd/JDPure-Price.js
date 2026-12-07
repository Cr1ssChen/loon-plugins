// 慢慢买价格查询和京东页内图表。接口流程参考用户提供的京东购物助手及其原作者。
// https://github.com/githubdulong/Script

(async function () {
  const storageKey = "JDPure_manmanbuy_auth";
  const captureUrl = /^https:\/\/apapia-sqk-weblogic\.manmanbuy\.com\/baoliao\/center\/menu(?:\?[^#]*)?$/i;
  const priceUrl = /^https:\/\/in\.m\.jd\.com\/product\/graphext\/(\d+)\.html(?:\?[^#]*)?$/i;
  const url = $request.url;

  if (captureUrl.test(url) && $request.method === "POST" && (typeof $response === "undefined" || !$response)) {
    const fields = readForm($request.body);
    if (!fields.c_mmbDevId) {
      $notification.post("慢慢买价格趋势", "未获取到认证信息", "请登录慢慢买后重新打开相关页面。");
      return {};
    }
    delete fields.token;
    const stored = $persistentStore.write(JSON.stringify(fields), storageKey);
    $notification.post("慢慢买价格趋势", stored ? "认证信息已保存在 Loon" : "认证信息保存失败",
      stored ? "可以关闭捕获开关，再打开京东价格趋势页。" : "请检查 Loon 的脚本运行状态。");
    return {};
  }

  const match = priceUrl.exec(url);
  const body = typeof $response !== "undefined" && $response && $response.body;
  if (!match || typeof body !== "string" || !/<body\b[^>]*>/i.test(body) || body.includes('id="jdpure-price"')) return {};

  let section;
  const stored = $persistentStore.read(storageKey);
  if (!stored) {
    section = '<p>请在 Loon 插件设置开启「捕获慢慢买认证」，再打开已登录的慢慢买 App。</p>';
  } else {
    try {
      const auth = JSON.parse(stored);
      if (!auth || !auth.c_mmbDevId) throw new Error("Missing credentials");
      const link = "https://item.jd.com/" + match[1] + ".html";
      const item = (await query("/basic/getItemBasicInfo", auth, {
        methodName: "getHistoryInfoJava", searchKey: link,
      })).result;
      if (!item || !item.spbh) throw new Error("Missing item");
      const history = (await query("/history/v2/getHistoryTrend", auth, {
        methodName: "getHistoryTrend2021", url: item.url || link, spbh: item.spbh,
      })).result;
      if (!history || !history.trend) throw new Error("Missing history");
      const details = (await query("/history/priceRemark", auth, {
        methodName: "priceRemarkJava", jiagequshiyh: history.trend,
      })).remark;
      section = drawHistory(details && details.ListPriceDetail);
    } catch (_) {
      section = '<p>暂时无法获取慢慢买价格。稍后重试，或重新捕获认证后再打开本页。</p>';
    }
  }

  const block = '<section id="jdpure-price" style="padding:12px;font:14px -apple-system,sans-serif">' +
    '<h2 style="font-size:16px;margin:0 0 8px">慢慢买历史价格</h2>' + section + '</section>';
  return { body: body.replace(/<body\b[^>]*>/i, (tag) => tag + block) };
})().then((result) => $done(result), () => $done({}));

function readForm(body) {
  const fields = Object.create(null);
  if (typeof body !== "string") return fields;
  for (const pair of body.split("&")) {
    const index = pair.indexOf("=");
    if (index < 1) continue;
    const decode = (text) => decodeURIComponent(text.replace(/\+/g, " "));
    fields[decode(pair.slice(0, index))] = decode(pair.slice(index + 1));
  }
  return fields;
}

function query(endpoint, auth, params) {
  const origin = "https://apapia-history-weblogic.manmanbuy.com";
  const payload = { ...auth, ...params, t: String(Date.now()), c_appver: "4.8.3.1" };
  delete payload.token;
  const signingParts = Object.keys(payload)
    .filter((key) => payload[key] != null && payload[key] !== "" && key.toLowerCase() !== "token")
    .sort()
    .map((key) => key.toUpperCase() + String(payload[key]).toUpperCase())
    .join("");
  // 慢慢买客户端接口使用原脚本的请求签名格式。
  const signingKey = "3E41D1331F5DDAFCD0A38FE2D52FF66F";
  payload.token = md5Ascii(encodeURIComponent(signingKey + signingParts + signingKey)).toUpperCase();
  const body = Object.entries(payload)
    .map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value)).join("&");
  return new Promise((resolve, reject) => {
    $httpClient.post({
      url: origin + endpoint,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 15_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 - mmbWebBrowse - ios",
      },
      body,
      timeout: 4500,
      "auto-redirect": false,
      "auto-cookie": false,
    }, (error, response, text) => {
      if (error || !response || response.status !== 200) return reject(new Error("Price request failed"));
      try {
        const data = JSON.parse(text);
        if (!data || ![2000, 6001, undefined].includes(data.code)) throw new Error("Price request rejected");
        resolve(data);
      } catch (err) {
        reject(err);
      }
    });
  });
}

function drawHistory(details) {
  if (!Array.isArray(details)) throw new Error("Missing price details");
  const entries = details.filter((item) => item && !["常购价格", "历史最高价"].includes(item.Name));
  if (!entries.length) return '<p>慢慢买暂无此商品的历史价格。</p>';
  const rows = entries.map(({ Name, Date: date, Price, Difference }) =>
    "<tr>" + [Name, date, Price, Difference].map((value) => "<td>" + escapeHtml(value) + "</td>").join("") + "</tr>"
  ).join("");
  const points = entries.map((item) => {
    const date = item.Name === "当前到手价" ? new Date().toISOString().slice(0, 10) : String(item.Date || "");
    const price = Number.parseFloat(String(item.Price || "").replace(/[￥¥,\s]/g, ""));
    return { date, time: new Date(date.replace(/-/g, "/")).getTime(), price };
  }).filter(({ time, price }) => Number.isFinite(time) && Number.isFinite(price))
    .sort((first, second) => first.time - second.time);
  return (points.length > 1 ? drawChart(points) : "") +
    '<table style="width:100%;border-spacing:4px;text-align:left">' +
    "<thead><tr><th>价格类型</th><th>日期</th><th>价格</th><th>变化</th></tr></thead><tbody>" +
    rows + "</tbody></table>";
}

function drawChart(points) {
  const data = JSON.stringify(points.map(({ time, price }) => [time, price]));
  return '<canvas id="jdpure-price-chart" width="600" height="240" style="display:block;width:100%;height:auto"></canvas>' +
    '<script>(function(){' +
    'var points=' + data + ';var c=document.getElementById("jdpure-price-chart"),g=c.getContext("2d");if(!g)return;' +
    'var prices=points.map(function(p){return p[1]}),lo=Math.min.apply(null,prices),hi=Math.max.apply(null,prices);' +
    'var first=points[0][0],last=points[points.length-1][0];g.strokeStyle="#e1251b";g.lineWidth=4;g.beginPath();' +
    'var coords=points.map(function(p,i){var x=12+576*(first===last?i/(points.length-1):(p[0]-first)/(last-first));' +
    'var y=194-156*(hi===lo?0.5:(p[1]-lo)/(hi-lo));if(i)g.lineTo(x,y);else g.moveTo(x,y);return [x,y]});g.stroke();' +
    'g.fillStyle=g.strokeStyle;coords.forEach(function(p){g.beginPath();g.arc(p[0],p[1],5,0,Math.PI*2);g.fill()});' +
    'g.font="22px sans-serif";g.fillText("¥"+hi,12,24);if(hi!==lo)g.fillText("¥"+lo,12,232);' +
    '})();</script>';
}

function escapeHtml(value) {
  return String(value ?? "—").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

// 调用方先做 URI 编码，因此输入为 ASCII。
function md5Ascii(text) {
  const words = new Uint32Array(Math.ceil((text.length + 9) / 64) * 16);
  for (let i = 0; i < text.length; i++) words[i >>> 2] |= text.charCodeAt(i) << ((i % 4) * 8);
  words[text.length >>> 2] |= 0x80 << ((text.length % 4) * 8);
  words[words.length - 2] = text.length * 8;
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const constants = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000));
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i++) {
      const round = i >>> 4;
      const mixes = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)];
      const offsets = [i, (5 * i + 1) % 16, (3 * i + 5) % 16, (7 * i) % 16];
      const shift = shifts[round * 4 + i % 4];
      const value = (a + mixes[round] + constants[i] + words[block + offsets[round]]) | 0;
      [a, b, c, d] = [d, (b + ((value << shift) | (value >>> (32 - shift)))) | 0, b, c];
    }
    state[0] = (state[0] + a) | 0;
    state[1] = (state[1] + b) | 0;
    state[2] = (state[2] + c) | 0;
    state[3] = (state[3] + d) | 0;
  }
  return state.map((word) => [0, 8, 16, 24]
    .map((shift) => ((word >>> shift) & 255).toString(16).padStart(2, "0")).join("")).join("");
}
