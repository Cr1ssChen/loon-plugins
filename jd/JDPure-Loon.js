// JDPure-Loon.js — 配套 JDPure-Loon.plugin
// 基于 Hey-sayiwanna 的 JDPure.v18.js。
// https://github.com/Hey-sayiwanna/Surge-Modules/blob/main/JDPure.v18.js
// v17：新增开关「我的页保留钱包」（默认关）：打开后京东「我的」的钱包栏（白条 / 金条 / 银行卡 / 钱包）和京东外卖「我的」的钱包楼层原样保留
// v16：京东外卖 App 首页顶部「钓个外卖」横条和「超级补贴」恢复原样（v15 的空楼层占位会多出一条白条），京东 App 秒送页照旧去掉
// v15：修京东外卖 App 首页第一家店被筛选栏盖住（外卖首页顶部楼层删空后 App 排版算错，现在留一个内容为空的楼层占位）
// v14：新品页连分页懒加载的楼层也一起藏（页面数据里的 paginationFlrs 名单）；外卖首页 / 翻页、搜索热榜先看有没有要去的东西，没有就不解析；
//      模块里把商品曝光 / 广告点击上报（sh.jd.com、ccc-x.jd.com）本地回成功，jddebug.com 探测域名直接解析到 0.0.0.0，不再等 DNS 超时
// v13：商品页去底部「您有 1 个红包即将过期」黄条（wareBusiness 的 BottomTipBar）和分享键上的「领福利」气泡（queryWechatDomainActivity_jsf）；
//      新品页改成「只藏不删」：v12 把楼层从页面数据里删掉，和服务器先渲染好的页面对不上，商品流顶上的分类就只剩文字了；
//      现在页面数据只去悬浮广告，其余楼层用样式藏起来；秒送购物页去右下角「下单返现」悬浮窗；
//      商品详情请求去掉 available-dictionary 头（模块里），服务器就不会回 Surge 解不开的字典压缩（dcb），脚本才处理得到
// v12：外卖「我的」去「每日赚钱 · 超级月卡 · 领券中心 · 亲密卡 · 签到领券」一排；
//      首页顶栏「特价」「新品」直接打开商品页，不再套多分栏容器（顶部「推荐 / 特价二手」「新品推荐 / 新奇集市…」那排没了）；
//      新品页只留商品流，去掉新发布 / 十点抢新 / 尖货抽签 / 天天领红包和悬浮广告；
//      秒送翻页接口 hours_feeds_page 也去插播横幅；
//      试关京东私有加密通道（basicConfig JDCronet 开关）：外卖往下滑时翻页请求先走私有通道被拒、要等十来秒才改走 HTTPS，就是「加载中」卡住的原因
// v11：只剩两个开关（顶栏保留「特价」「新品」），首页图标、特价分栏、搜索热榜、秒送常点 / 购物页图标 / 外卖横条全去，按 functionId 分发
// 脚本异常时放行原请求或响应。
function jdpure() {
  const url = ($request && $request.url) || "";
  const ua = (() => { const h = ($request && $request.headers) || {}; for (const k of Object.keys(h)) if (k.toLowerCase() === "user-agent") return String(h[k]); return ""; })();

  // 「我的」三栏由 Loon 开关控制；顶栏兼容京东设置页保存的值。
  const args = { top_keep_tejia: 1, top_keep_new: 0, keep_wallet: 0, hide_jd_service: 0, hide_interactive_game: 1, mine_debug: 0 };
  const pluginArgs = typeof $argument === "undefined" ? null : $argument;
  const rawArgs = typeof pluginArgs === "string"
    ? (() => { try { return JSON.parse(pluginArgs); } catch (_) { return null; } })()
    : pluginArgs;
  const keys = Array.isArray(rawArgs)
    ? (rawArgs.length >= 5 ? ["top_keep_tejia", "top_keep_new", "hide_wallet", "hide_jd_service", "hide_interactive_game", "mine_debug"] :
      ["top_keep_tejia", "top_keep_new", "keep_wallet"])
    : [...Object.keys(args), "hide_wallet"];
  let hasWalletSwitch = false;
  if (rawArgs && typeof rawArgs === "object") {
    for (const [index, key] of keys.entries()) {
      const value = Array.isArray(rawArgs) ? rawArgs[index] : rawArgs[key];
      if (!/^(?:true|false|0|1)$/i.test(String(value))) continue;
      const on = /^(?:true|1)$/i.test(String(value));
      if (key === "hide_wallet") args.keep_wallet = Number(!on);
      else args[key] = Number(on);
      if (key === "keep_wallet" || key === "hide_wallet") hasWalletSwitch = true;
    }
  }
  const store = typeof $persistentStore === "undefined" ? null : $persistentStore;
  const readStore = (key) => store ? store.read(key) : null;
  const writeStore = (value, key) => {
    try { return store ? store.write(value, key) === true : false; } catch (_) { return false; }
  };
  const SETTINGS_KEY = "JDPure_settings";
  let saved = null;
  try { const raw = readStore(SETTINGS_KEY); if (raw) saved = JSON.parse(raw); } catch (_) { saved = null; }
  if (saved && typeof saved === "object") for (const k of ["top_keep_tejia", "top_keep_new", "keep_wallet"]) if (k in saved && (k !== "keep_wallet" || !hasWalletSwitch)) args[k] = Number(saved[k]) ? 1 : 0;

  // 设置页由脚本应答，其他本地响应由插件的 Rewrite 提供。
  if (typeof $response === "undefined" || !$response) {
    if (args.mine_debug && /^https?:\/\/(?:(?:beta-)?api\.m\.jd\.com|api-ai\.jd\.com)\/(?:client\.action|api)(?:[?]|$)/i.test(url)) {
      reportMineRequest();
      return $done({});
    }
    if (/^https?:\/\/pro\.m\.jd\.com\/jdpure\//.test(url)) return settingsPage();
    return $done({});
  }
  const body = $response && typeof $response.body === "string" ? $response.body : "";
  const debugEndpoint = args.mine_debug && /[?&]functionId=(personinfoBusiness|wmHome)(?:[&#]|$)/.exec(url);
  if (debugEndpoint) {
    console.log("[京东我的诊断] " + debugEndpoint[1] + " 已命中，钱包=" + Number(!args.keep_wallet) +
      " 服务=" + args.hide_jd_service + " 游戏=" + args.hide_interactive_game + " 正文长度=" + body.length);
  }
  if (body.length < 10) return $done({});

  // 3. H5 活动页（秒送「购物」页 / 新品页）
  if (/\/mall\/active\/(?:3qiRpDyYgnnYFbuzuTatBgbKdtFr|3ejBfFZtaQMQ4RYpBxHekmm9vyrs)\//.test(url)) return h5Page();

  const m = url.match(/[?&]functionId=([^&#]+)/);
  let fid = m ? m[1] : "";
  try { fid = decodeURIComponent(fid); } catch (_) {}
  // 商品详情（约 200 KB，下单主流程）不整包解析再生成，只把「BottomTipBar」这一段原样剪掉，其余一个字节都不动
  if (fid === "wareBusiness") {
    const cut = cutKey(body, "BottomTipBar");
    return $done(cut === body ? {} : { body: cut });
  }
  const H = handlers();
  const handler = (Object.prototype.hasOwnProperty.call(H, fid) && H[fid]) || (/^uniformRecommend/.test(fid) ? recommend : /^hours_feeds_\d+$/.test(fid) ? hoursFeeds : /^queryMessages/.test(fid) ? queryMessages : /^(?:payFinish|getPayFinish)\w*$/.test(fid) ? payFinish : /^(?:dp|dianping)/.test(fid) ? dianping : null);
  if (!handler) return $done({});
  // 大响应先看一眼有没有要改的东西，没有就不解析
  const NEED = {
    queryWechatDomainActivity_jsf: /bubbleTextContent/,
    hotSearchTerms: /"rankName"/,
    hours_feeds_page: /CMS_Banner|Retail_Hot_Products/
  };
  const need = NEED[fid] || (/^hours_feeds_\d+$/.test(fid) ? /Operation_Tags|HotProductFloor|CMS_Banner|Retail_Hot_Products|"floorStyle":"?92\b/ : null);
  if (need && !need.test(body)) return $done({});
  const c = body.charAt(0) === "{" ? "{" : body.trimStart().charAt(0);
  if (c !== "{") {
    if (debugEndpoint) console.log("[京东我的诊断] 正文不是 JSON 对象");
    return $done({});
  }
  let obj;
  try { obj = JSON.parse(body); } catch (_) {
    if (debugEndpoint) console.log("[京东我的诊断] JSON 解析失败");
    return $done({});
  }
  if (!obj || typeof obj !== "object") return $done({});
  if (debugEndpoint) inspectMineStructure(obj);
  let changed = false;
  try { changed = handler(obj) === true; } catch (_) { changed = false; }
  return $done(changed ? { body: JSON.stringify(obj) } : {});

  // ───────────────────────── H5 页 ─────────────────────────
  // 页面是服务器先渲染好再由页面脚本接管的，楼层不能从数据里删（删了对不上，样式会乱），只用样式藏：
  //   购物页：顶部两排图标（class=quickLinks）；新品页：除商品流（providerData 里带 tabList 的那层）以外的楼层（class=module_楼层号）。
  // 悬浮广告（「下单返现」「赢明星红包」）不在服务器渲染的页面里，可以安全地从数据里去掉
  function h5Page() {
    if (body.includes("jdpure-h5")) return $done({});
    const shop = url.includes("3qiRpDyYgnnYFbuzuTatBgbKdtFr");
    const hide = shop ? [".quickLinks"] : [];
    let out = body;
    const mark = "window.__react_data__ = ";
    const st = body.indexOf(mark);
    const a = st < 0 ? -1 : st + mark.length;
    const b = a < 0 ? -1 : body.indexOf("\n", a);
    if (b > a) {
      let raw = body.slice(a, b).trimEnd();
      const semi = raw.endsWith(";");
      if (semi) raw = raw.slice(0, -1);
      let d = null;
      try { d = JSON.parse(raw); } catch (_) { d = null; }
      const ad = d && d.activityData;
      if (ad && Array.isArray(ad.floorList)) {
        if (!shop) {
          const isFeed = (f) => f && f.providerData && Array.isArray(f.providerData.tabList);
          const feed = ad.floorList.find(isFeed);
          if (feed) {
            // 页面里已有的楼层 + 分页名单里往下滑才加载的楼层，除了商品流全藏
            const ids = new Set();
            for (const f of ad.floorList) if (f && f !== feed && f.moduleId != null) ids.add(String(f.moduleId));
            try { for (const g of JSON.parse(ad.paginationFlrs || "[]")) if (Array.isArray(g)) for (const id of g) ids.add(String(id)); } catch (_) {}
            ids.delete(String(feed.moduleId));
            for (const id of ids) if (/^\d+$/.test(id)) hide.push(".module_" + id);
          }
        }
        const isFloat = (f) => f && f.template === "floatLayer";
        if (ad.floorList.some(isFloat) || (Array.isArray(ad.floatLayerList) && ad.floatLayerList.length)) {
          ad.floorList = ad.floorList.filter((f) => !isFloat(f));
          if (Array.isArray(ad.orderedFloorList)) ad.orderedFloorList = ad.orderedFloorList.filter((f) => !isFloat(f));
          ad.floatLayerList = [];
          if ("haveFloatLayer" in ad) ad.haveFloatLayer = false;
          // 写回同一行；</ 和 U+2028/2029 要转义，不然会截断页面里的 <script>
          const json = JSON.stringify(d).replace(/<\//g, "<\\/").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
          out = body.slice(0, a) + json + (semi ? ";" : "") + body.slice(b);
        }
      }
    }
    const i = out.indexOf("</head>");
    if (hide.length && i > 0) out = out.slice(0, i) + '<style id="jdpure-h5">' + hide.join(",") + "{display:none!important}</style>" + out.slice(i);
    return $done(out === body ? {} : { body: out });
  }

  // ───────────────────────── 工具 ─────────────────────────
  function isAd(it) {
    if (!it || typeof it !== "object") return false;
    if (it.isAd === 1 || it.isAd === true || it.isAd === "1" || it.adFlag === 1 || it.adFlag === true || it.adFlag === "1") return true;
    if (it.ad_info || it.advertInfo || it.adInfo || it.adSource) return true;
    if (typeof it.clickUrl === "string" && /(?:jzt|img-x|c-nfa|cm|bdsp(?:-x)?|dsp-x)\.jd\.com|ad\.3\.cn/i.test(it.clickUrl)) return true;
    return /^(?:recommend_surveyPositive|recommend_surveyProfile|recommend_JDUR_interactive|recommend_ad_\w+)$/i.test(String(it.templateId || it.mId || it.refId || it.floorType || it.moduleId || ""));
  }
  // 删掉对象里存在的键，返回是否删过
  function del(o, keys) {
    let hit = false;
    if (o && typeof o === "object") for (const k of keys) if (k in o) { delete o[k]; hit = true; }
    return hit;
  }
  // 过滤数组字段，返回是否变了
  function filt(o, k, keep) {
    const a = o && o[k];
    if (!Array.isArray(a)) return false;
    const b = a.filter(keep);
    if (b.length === a.length) return false;
    o[k] = b;
    return true;
  }
  // 特价页的 babelChannel：首页顶栏「特价」链接里带（16.2.0 是 ttt49），处理 welcomeHome 时记下来
  function isTejia(o) {
    const cp = o && o.channelPoint;
    if (!cp || !cp.babelChannel) return false;
    const ch = String(cp.babelChannel);
    return ch === "ttt49" || String(readStore("JDPure_tejia_channel") || "").split(",").includes(ch);
  }

  // ───────────────────────── 各接口 ─────────────────────────
  // functionId → 处理函数（函数声明会提升，上面分发时就能用）
  function handlers() {
    return {
      basicConfig, start, queryMessagesV1326: queryMessages, accountButtonV714: accountButton, msgConfig, cart,
      qryAppBabelFloors: babelFloors, queryUpgradeMultiTab: babelTabs, welcomeHome,
      payFinish: payFinish, getPayFinish: payFinish, myOrderInfo, deliverLayer, orderTrackBusiness: deliverLayer,
      personinfoBusiness: personinfo, myjdSetBusiness: myjdSet, jdDiscoveryFloorWithList: discovery, videoHb_newCustomerHbLayer: newCustomerHb,
      hotSearchTerms, queryWechatDomainActivity_jsf: shareBubble, hours_home: hoursHome, hours_feeds_page: hoursFeedsPage, wmHome, getTabHomeInfo: tabHomeInfo, queryFloorDataForColor: floorDataForColor
    };
  }

  function basicConfig(obj) {
    const d = obj.data;
    if (!d || typeof d !== "object") return false;
    if (d.JDHttpToolKit && d.JDHttpToolKit.httpdns) { d.JDHttpToolKit.httpdns.httpdns = "0"; d.JDHttpToolKit.httpdns.dnsvip = ""; }
    if (d.JDHttpToolKit && d.JDHttpToolKit.dnsvipV6) d.JDHttpToolKit.dnsvipV6.dnsvip_v6 = "";
    const fc = d.JDFoundationConfig;
    if (fc && fc.NetworkConfig) { fc.NetworkConfig.encryptTransmission = "0"; fc.NetworkConfig.encryptFailedThreshold = 1; }
    if (fc && fc.PhcEngineConfig) fc.PhcEngineConfig.phcEngineConfig = "0";
    if (d.JDReact && d.JDReact.JDReactDNS) d.JDReact.JDReactDNS.switch = "0";
    if (d.JDCart && d.JDCart.requestEncryption) d.JDCart.requestEncryption.isRequestBodyEncrypt = "0";
    const s = d.JDSearch;
    if (s && s.couponEncryptBodySwitcher) s.couponEncryptBodySwitcher.shouldOpenEncrypt = "0";
    if (s && s.searchRequest) s.searchRequest.isEncryptBody = "0"; // 搜索请求不加密，走普通 HTTPS
    // 消息页底部推荐抽屉（source 101）本地缓存张数改 0，不然接口回空了还显示上次的
    const cc = d.JDUniformRecommend && d.JDUniformRecommend.cacheCardCount;
    if (cc && cc.value && typeof cc.value === "object") cc.value["101"] = "0";
    const personalTN = d.JDPersonalTN;
    const floorOptions = personalTN?.TNOtherFloorPerfOptKeys;
    if (floorOptions && typeof floorOptions === "object" && "threeInOneFloorCacheOpt" in floorOptions) {
      floorOptions.threeInOneFloorCacheOpt = "0";
    } else if (typeof floorOptions === "string" && floorOptions.includes("threeInOneFloorCacheOpt")) {
      try {
        const parsed = JSON.parse(floorOptions);
        if (parsed && typeof parsed === "object" && "threeInOneFloorCacheOpt" in parsed) {
          parsed.threeInOneFloorCacheOpt = "0";
          personalTN.TNOtherFloorPerfOptKeys = JSON.stringify(parsed);
        }
      } catch (_) {}
    }
    if (d.JDMyJd && d.JDMyJd.recommendPreloadSwitchV15110) d.JDMyJd.recommendPreloadSwitchV15110.value = "0";
    const msg = d.JDMessage;
    if (msg && msg.socketmonitor) { msg.socketmonitor.isSocketEstablishedAhead = 0; msg.socketmonitor.isSocketReport = 0; }
    if (msg && msg.pushguide) { msg.pushguide.popUpTimes = "0"; msg.pushguide.requestTimes = "0"; msg.pushguide.pushDialogStyle4 = "0"; }
    if (d.JDXView && d.JDXView.TejiaTabTip && d.JDXView.TejiaTabTip.config) d.JDXView.TejiaTabTip.config.disable = true;
    if (d.JDXView && d.JDXView.xviewLaunchReqOptA2) d.JDXView.xviewLaunchReqOptA2.close = 1;
    // v12：私有加密通道（抓包里首字节 16 5f 58 的连接，模块一直在拦）的开关和走它的接口名单都在 JDCronet 里（加密的），删掉让请求直接走 HTTPS，
    //      省掉每次启动一百多次被拒的连接，也让秒送翻页不用先失败再等十来秒
    if (d.JDCronet) del(d.JDCronet, ["enc_switch", "enc_businessTask"]);
    return true;
  }

  // 开屏广告
  function start(obj) {
    let ch = false;
    if (Array.isArray(obj.images) && obj.images.length) { obj.images = []; ch = true; }
    if (Array.isArray(obj.data) && obj.data.length) { obj.data = []; ch = true; }
    if ("showTimesDaily" in obj && obj.showTimesDaily !== 0) { obj.showTimesDaily = 0; ch = true; }
    return ch;
  }

  // 推荐接口：只动首页（9）/ 特价页（93）/ 购物车（6）/ 消息页抽屉（101），商品卡片流（38 等）原样放行
  function recommend(obj) {
    if (/[?&]appid=MessageCenter(?:&|$)/i.test(url)) {
      for (const k of Object.keys(obj)) delete obj[k];
      Object.assign(obj, { code: "0", hasNext: false, wareInfoList: [], floors: [], data: [], list: [] });
      return true;
    }
    if (fid === "uniformRecommend") {
      // 消息页抽屉：第 1 页带 recommend_message_tab，往下滑的每一页都带 userFlagInfo + isRetry + title（商品卡片流三个都没有）
      const isMsg = (obj.tabTnInfo && JSON.stringify(obj.tabTnInfo).includes("recommend_message_tab")) || ("userFlagInfo" in obj && "isRetry" in obj && "title" in obj);
      if (!isMsg) return false;
      obj.wareInfoList = []; obj.tabs = []; obj.hasNext = false; delete obj.interactiveTab;
      return true;
    }
    if (fid === "uniformRecommend6") { // 购物车底部「快点来看看」
      if (!Array.isArray(obj.wareInfoList)) return false;
      obj.wareInfoList = []; obj.hasNext = false;
      if ("title" in obj) obj.title = "";
      if ("dmTitle" in obj) obj.dmTitle = "";
      return true;
    }
    const home = fid === "uniformRecommend9", tejia = fid === "uniformRecommend93";
    if (!home && !tejia) return false;
    let ch = false;
    // v11：特价页商品流上面那排分类（推荐 / 特价权益 / 数码 / 休闲食品…31 个）整排去掉，只看「推荐」
    if (tejia && Array.isArray(obj.tabs) && obj.tabs.length) { obj.tabs = []; delete obj.tabTnInfo; ch = true; }
    const list = obj.wareInfoList;
    if (Array.isArray(list) && list.length) {
      const kept = list.filter((it) => {
        if (!it || isAd(it)) return false;
        if (it.isMonetized === true || it.isMonetized === "true" || it.isMonetized === "True") return false;
        if (String(it.itemType) === "66") return false;          // 直播间卡片
        if (home && String(it.isStoreGoods) === "1") return false; // 首页里的秒送外卖门店商品
        return true;
      });
      if (kept.length && kept.length !== list.length) { obj.wareInfoList = kept; ch = true; }
      // 首页商品点开走完整商品详情页（去掉 rec_mini 沉浸式卡片跳转）
      if (home) for (const it of obj.wareInfoList) if (it && it.jumpUrlType === "rec_mini") { delete it.jumpUrlType; delete it.jumpDesUrl; delete it.isJumpApp; ch = true; }
    }
    return ch;
  }

  // 消息页：「优惠」「互动」照常显示，点进去是空的；红点清零，活动日历去掉
  function queryMessages(obj) {
    let ch = false;
    const isPromo = (x) => x && (/^(?:Promotion|Interact)$/.test(String(x.tabName)) || String(x.accountType) === "2" || String(x.accountType) === "12" || x.tabId === "1_2" || x.tabId === "1_12");
    if (Array.isArray(obj.topTabList)) {
      for (const p of obj.topTabList.filter(isPromo)) {
        if (p.bubblesCount || p.redPoint || p.oldBubblesCount || p.oldRedPoint) ch = true;
        p.bubblesCount = 0; p.oldBubblesCount = 0; p.redPoint = false; p.oldRedPoint = false;
        if ("msgTitle" in p) p.msgTitle = "";
      }
      const cur = typeof obj.index === "number" ? obj.topTabList[obj.index] : null;
      if (cur && isPromo(cur)) {
        if (Array.isArray(obj.msgEntityList) && obj.msgEntityList.length) { obj.msgEntityList = []; ch = true; }
        if (Array.isArray(obj.msgAccountList) && obj.msgAccountList.length) { obj.msgAccountList = []; ch = true; }
        obj.cursor = null;
      }
    }
    if (obj.activityCard) { obj.activityCard = null; ch = true; }
    if (obj.harmonyShowTabFeeds === true) { obj.harmonyShowTabFeeds = false; ch = true; }
    return ch;
  }
  // 点进「优惠」时右上角的「权益中心」按钮
  function accountButton(obj) {
    if (!Array.isArray(obj.button) || !obj.button.some((b) => b && (/rights\.m\.jd\.com/.test(String(b.landPageUrl || "")) || b.name === "权益中心"))) return false;
    obj.button = null;
    return true;
  }
  // 消息页抽屉不吸底、露出高度 0
  function msgConfig(obj) {
    const ab = obj.abtestResultMap;
    let ch = false;
    if (ab && ab.feedStickyBottom && ab.feedStickyBottom.result && ab.feedStickyBottom.result.hitFeedStickyBottom === "1") { ab.feedStickyBottom.result.hitFeedStickyBottom = "0"; ch = true; }
    if (ab && ab.feedHeightTest && ab.feedHeightTest.result && ab.feedHeightTest.result.feedHeight !== "0") { ab.feedHeightTest.result.feedHeight = "0"; ch = true; }
    return ch;
  }
  // 购物车：去「推荐榜单」、优惠福利券卡
  function cart(obj) {
    if (!obj.cartInfo || typeof obj.cartInfo !== "object") return false;
    let ch = del(obj, ["emptyCartRecommendFloor"]);
    if (obj.coupon && typeof obj.coupon === "object" && obj.coupon.couponId) { delete obj.coupon; ch = true; }
    if (obj.cartInfo.isShieldBottomRecommFlag === false) { obj.cartInfo.isShieldBottomRecommFlag = true; ch = true; }
    return ch;
  }

  // 原生活动页：所有页面去弹出浮层；特价页只留商品流楼层
  function babelFloors(obj) {
    let ch = false;
    if (Array.isArray(obj.floatLayerList) && obj.floatLayerList.length) { obj.floatLayerList = []; ch = true; }
    if (isTejia(obj) && Array.isArray(obj.floorList)) {
      const feeds = obj.floorList.filter((f) => f && f.template === "feeds");
      if (feeds.length && feeds.length !== obj.floorList.length) { obj.floorList = feeds; ch = true; }
    }
    return ch;
  }
  // 特价页顶部分栏（推荐 / 9.9包邮 / 今日特价 / 特价二手…）只留第一个「推荐」
  function babelTabs(obj) {
    const mt = obj.upgradeMultiTab;
    if (!isTejia(obj) || !mt || !Array.isArray(mt.topTabList)) return false;
    let ch = false;
    if (mt.topTabList.length > 1) { mt.topTabList = mt.topTabList.slice(0, 1); mt.topTabIndex = 0; ch = true; }
    if (mt.tabConfig && del(mt.tabConfig, ["beckonLayerConfig"])) ch = true; // 进页面 10 秒后飘出来的动图
    return ch;
  }

  // 首页
  function welcomeHome(obj) {
    let ch = false;
    const mt = obj.multipleTabs && obj.multipleTabs.content;
    if (mt && Array.isArray(mt.data)) {
      // 顶栏：首页、秒送一直在；特价、新品看开关
      const keep = new Set(["首页", "秒送"]);
      if (args.top_keep_tejia) keep.add("特价");
      if (args.top_keep_new) keep.add("新品");
      for (const tb of mt.data) {
        if (tb && String(tb.tabName || "").trim() === "特价" && typeof tb.url === "string") {
          const bc = tb.url.match(/[?&]babelChannel=([A-Za-z0-9_]+)/);
          if (bc && bc[1] !== readStore("JDPure_tejia_channel")) writeStore(bc[1], "JDPure_tejia_channel");
        }
      }
      const kept = mt.data.filter((tb) => tb && (keep.has(String(tb.tabName || "").trim()) || String(tb.tabType) === "0"));
      if (kept.length && kept.length !== mt.data.length) { mt.data = kept; ch = true; }
      // v12：「特价」「新品」的链接去掉 mTabId，直接打开商品页，不再套顶部那排分栏（推荐 / 特价二手…）
      for (const tb of mt.data) {
        if (tb && /^(?:特价|新品)$/.test(String(tb.tabName || "").trim()) && typeof tb.url === "string" && /[?&]mTabId=/.test(tb.url)) {
          tb.url = tb.url.replace(/([?&])mTabId=[^&#]*&?/, "$1").replace(/[?&]$/, "");
          ch = true;
        }
      }
    }
    // 右上角轮播活动、活动日历引导、皮肤 / 浮层
    if (del(obj, ["promotionTabs", "calender", "floatLayer", "topBgImgBig", "pullDownFloor", "skinConfig", "searchIcon"])) ch = true;
    if (Array.isArray(obj.webViewFloorList) && obj.webViewFloorList.length) { obj.webViewFloorList = []; ch = true; }
    // 楼层：活动卡片（hybrid）、图标（dynamicIcon，v11 整排去掉）、各种浮层，只留搜索框和商品流
    const DROP = new Set(["hybrid", "dynamicIcon", "bottomXview", "float", "photoCeiling", "ruleFloat", "searchIcon", "topRotate", "tabBarAtmosphere", "xview", "popWindow", "appcenter", "kingkong", "categoryTab", "category", "subTab", "navTab", "topTab", "headTab", "multiTab"]);
    if (filt(obj, "floorList", (fl) => fl && !DROP.has(String(fl.type || "")) && !isAd(fl))) ch = true;
    return ch;
  }

  // 支付完成页 / 订单 / 物流页里的广告楼层
  function payFinish(obj) {
    const AD = new Set(["pay_finish_waimai_rec_floor", "pay_finish_plus_prize_floor", "pay_finish_three_gift_floor", "pay_finish_pull_weed_floor", "pay_finish_nine_box_floor", "pay_finish_compress_nineBox_floor", "pay_finish_channel_flow_floor", "pay_finish_share_growth_floor", "recommendfloor", "recommendFloor", "bannerFloor"]);
    const keep = (f) => f && !AD.has(String(f.mId || f.refId || f.moduleId || f.floorId || "")) && !isAd(f);
    let ch = filt(obj, "floors", keep);
    if (obj.data && filt(obj.data, "floors", keep)) ch = true;
    if (obj.result && filt(obj.result, "floors", keep)) ch = true;
    return ch;
  }
  function myOrderInfo(obj) {
    const AD = new Set(["bannerFloor", "bpDynamicFloor", "plusFloor", "recommendfloor", "recommendFloor", "order_detail_plant_grass", "plantGrassFloor", "waimaiRecFloor"]);
    return filt(obj, "floors", (f) => f && !AD.has(String(f.mId || f.refId || "")));
  }
  function deliverLayer(obj) {
    const AD = new Set(["banner", "jdDeliveryBanner", "recommendfloor", "recommendFloor", "order_detail_plant_grass", "plantGrassFloor"]);
    const a = del(obj, ["bannerInfo"]);
    return filt(obj, "floors", (f) => f && !AD.has(String(f.mId || f.refId || ""))) || a;
  }

  // 我的页
  // 京东 16.2 的三合一楼层与旧版单独钱包楼层分别处理。
  function floorMatches(floor, idPattern, templatePattern) {
    if ([floor.mId, floor.refId].some(id => idPattern.test(String(id || "")))) return true;
    return [floor.tnConfig, floor.data?.tnConfig].some(config => config &&
      [config.templateId, config.url].some(value => templatePattern.test(String(value || ""))));
  }

  function isCombinedMineFloor(floor) {
    return floorMatches(floor, /^(?:jdmine_)?threeInOneFloor(?:_v26)?$/i, /threeInOneFloor/i);
  }

  function isWalletFloor(floor) {
    return floorMatches(floor, /^(?:simpleCardFloorTN|simpleCardFloor_v26|newWalletIdFloor|walletFloor(?:_v26)?)$/i, /(?:simpleCardFloor|walletFloor)/i);
  }

  // 真机诊断只记录 functionId。提交的请求与响应始终原样通过。
  function reportMineRequest() {
    const headers = $request.headers || {};
    const page = Object.keys(headers).find(key => key.toLowerCase() === "x-referer-page");
    if (!page || headers[page] !== "MyJdHomeViewController") return;
    const match = /[?&]functionId=([A-Za-z][A-Za-z0-9_]{0,63})(?:[&#]|$)/.exec(url);
    if (!match) return;
    const endpoint = match[1];
    console.log("[京东我的诊断] 发现接口 " + endpoint);
    const key = "JDPure_mine_probe_v1";
    const now = Date.now();
    let previous;
    try { previous = JSON.parse(readStore(key) || "null"); } catch (_) {}
    const fresh = previous && now - previous.timestamp < 180000 && Array.isArray(previous.endpoints);
    const endpoints = fresh ? previous.endpoints.filter(id => typeof id === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(id)) : [];
    if (endpoints.includes(endpoint) || endpoints.length >= 6) return;
    endpoints.push(endpoint);
    if (writeStore(JSON.stringify({timestamp: fresh ? previous.timestamp : now, endpoints}), key) && typeof $notification !== "undefined") {
      $notification.post("京东我的诊断", "已识别页面接口", endpoints.join(", "));
    }
  }

  // 只记录白名单字段、数组数量及三个固定栏目标签，不输出响应数据。
  function inspectMineStructure(obj) {
    const tags = new Set(["钱包", "我的钱包", "京东服务", "互动游戏"]);
    const schemaKey = /^(?:(?:jd|main|sub|left|center|middle|right|top|bottom|threeInOne)?(?:data|tnData|bizData|floor|module|title|subTitle|desc|text|value|head|header|label|name|layout|body|card|banner|node|column|col|row|list|item|entry|content|cell|section|wrapper|slot|group|service|wallet|interactiveGame|game|link|image|icon|resource|config|fields|template)(?:s|Data|List|Info|Config|Map|Container)?)$/i;
    const skip = /(?:token|cookie|authoriz|session|password|mobile|phone|address|account|user|buyer|orderId|pin|secret)/i;
    const labelPaths = [];
    const arrays = [];
    let visited = 0;
    function walk(value, prefix, depth) {
      if (depth > 12 || visited++ > 4500) return;
      if (typeof value === "string") {
        const label = value.replace(/<[^>]*>/g, "").trim();
        if (tags.has(label) && labelPaths.length < 28) labelPaths.push(label + "@" + prefix);
        return;
      }
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) {
        if (arrays.length < 20) arrays.push(prefix + "(" + value.length + ")");
        for (let i = 0; i < Math.min(value.length, 12); i++) walk(value[i], prefix + "[" + i + "]", depth + 1);
        return;
      }
      let masked = 0;
      for (const [key, child] of Object.entries(value)) {
        if (skip.test(key)) continue;
        const field = schemaKey.test(key) ? key : "_" + ++masked;
        walk(child, prefix + "." + field, depth + 1);
      }
    }
    const lists = [obj.floors, obj.others?.floors, obj.data?.floors, obj.data?.others?.floors];
    const combined = lists.flatMap(list => Array.isArray(list) ? list.filter(floor => floor && isCombinedMineFloor(floor)) : []);
    console.log("[京东我的诊断] 楼层数=" + lists.map(list => Array.isArray(list) ? list.length : 0).join("/") +
      "，三合一=" + combined.length);
    combined.slice(0, 2).forEach((floor, index) => walk(floor.data, "floor" + index + ".data", 0));
    for (const entry of labelPaths) console.log("[京东我的诊断] " + entry);
    if (arrays.length) console.log("[京东我的诊断] 数组 " + arrays.join(" | "));
  }

  function cleanCombinedMineFloor(floor) {
    const hide = { wallet: !args.keep_wallet, service: !!args.hide_jd_service, game: !!args.hide_interactive_game };
    if (!Object.values(hide).some(Boolean)) return false;
    const columnNames = new Map([
      ["钱包", "wallet"], ["我的钱包", "wallet"], ["wallet", "wallet"], ["jdwallet", "wallet"], ["walletlist", "wallet"],
      ["京东服务", "service"], ["jdservice", "service"], ["jdservicelist", "service"], ["service", "service"], ["servicelist", "service"],
      ["互动游戏", "game"], ["interactivegame", "game"], ["interactivegamelist", "game"], ["game", "game"], ["gamelist", "game"],
    ]);
    const name = value => typeof value === "string" ? columnNames.get(value.trim().toLowerCase().replace(/[_-]/g, "")) : undefined;
    function identify(node) {
      if (!node || typeof node !== "object" || Array.isArray(node)) return undefined;
      const kinds = new Set();
      for (const info of [node, node.header, node.data]) {
        if (!info || typeof info !== "object") continue;
        for (const value of [info.title, info.name, info.text, info.label, info.columnType, info.type, info.id, info.mId, info.refId]) {
          const kind = name(value) || name(value?.text) || name(value?.value) || name(value?.title);
          if (kind) kinds.add(kind);
        }
      }
      return kinds.size === 1 ? kinds.values().next().value : undefined;
    }
    const labelKey = /^(?:title|head|header|name|label|text|subtitle|subTitle|desc|description|value)(?:s|List|Info)?$/i;
    const alignedKey = /^(?:columns?|columnData|columnContents?|nodes?|cards?|cardList|items?|sections?|content|contents|body|data|banners?|images?|links?|subtitles?|descs?|descriptions?|bannerList|itemList|contentList)$/i;
    const headingKey = /^(?:titles|headers|headList|headerList|titleList|labels|labelList)$/i;
    function hasColumnBody(node) {
      return [node, node?.data].some(value => value && typeof value === "object" &&
        Object.entries(value).some(([key, part]) => !labelKey.test(key) &&
          (name(key) || alignedKey.test(key)) && part !== null && typeof part === "object"));
    }
    let changed = false;
    function visit(node, depth) {
      if (!node || typeof node !== "object" || depth > 12) return;
      if (Array.isArray(node)) {
        for (let index = node.length - 1; index >= 0; index--) {
          const child = node[index];
          const kind = hasColumnBody(child) ? identify(child) : undefined;
          if (kind && hide[kind]) { node.splice(index, 1); changed = true; }
          else if (!kind) visit(child, depth + 1);
        }
        return;
      }
      const rows = Object.entries(node);
      const heading = rows.find(([key, value]) => headingKey.test(key) && Array.isArray(value) && value.length === 3 &&
        new Set(value.map(label => name(label) || identify(label))).size === 3 &&
        value.every(label => name(label) || identify(label)));
      let aligned = [];
      if (heading) {
        const content = rows.filter(([key, value]) => alignedKey.test(key) && Array.isArray(value) && value.length === 3);
        if (content.some(([key]) => !labelKey.test(key))) {
          const visible = heading[1].map(label => !hide[name(label) || identify(label)]);
          aligned = [heading[0], ...content.map(([key]) => key)];
          if (visible.includes(false)) {
            for (const key of aligned) node[key] = node[key].filter((_, index) => visible[index]);
            changed = true;
          }
        }
      }
      for (const [key, value] of rows) {
        if (!value || typeof value !== "object" || labelKey.test(key) || aligned.includes(key)) continue;
        const kind = name(key) || (hasColumnBody(value) ? identify(value) : undefined);
        if (kind && hide[kind]) {
          if (Array.isArray(value) && !value.length) continue;
          if (Array.isArray(value)) node[key] = [];
          else delete node[key];
          changed = true;
        } else if (!kind) visit(value, depth + 1);
      }
    }
    visit(floor.data, 0);
    return changed;
  }

  function personinfo(obj) {
    const DROP = new Set(["bigSaleFloor", "conciseBigSaleFloor", "conciseBigSaleTNFloor", "conciseBigSaleFloorTNLarge", "newBigSaleFloor", "newBigSaleFloorTN", "behaviorFloor", "behaviorFloor_v26", "jdmine_behavior_move", "buyOften", "newAttentionCard", "newStyleAttentionCard", "wmAttentionTN", "elder_attention", "newsFloor", "noticeFloor", "plusFloor", "recommendfloor", "recommendFloor", "recommendFloorTN", "iconToolFloor", "joyFloor", "gameFloor", "loanFloor", "financeFloor", "actionTNFloor"]);
    const POP = ["commonPopup", "commonPopup_dynamic", "floatLayer", "equityTips", "equityWindows", "equityFloatLayer", "page_tips", "page_windows", "vpage_windows", "freqCardInfoList", "lottieFatigue", "lottieFatigueInfo", "sidebarXview", "dialogXview", "tipsXview", "newPlusBlackCard", "plusBlackCard", "studentCard", "titleBarIconBubble", "titleBarIconBubbleHeadGp", "serviceStripInfo"];
    const TN = ["cardList", "cardListStatic", "giftInfo", "lottieList", "lottieFatigue", "redDotList", "bannerList", "tipsInfo", "newsInfo", "concisePlusInfo"];
    if (!args.keep_wallet) TN.push("walletList");
    let ch = false;
    const clean = (floors) => {
      if (!Array.isArray(floors)) return floors;
      const out = [];
      for (const f of floors) {
        if (!f || typeof f !== "object") continue;
        if (DROP.has(String(f.mId || "")) || DROP.has(String(f.refId || ""))) { ch = true; continue; }
        if (isCombinedMineFloor(f)) {
          if (cleanCombinedMineFloor(f)) ch = true;
          out.push(f);
          continue;
        }
        if (isWalletFloor(f)) {
          if (args.keep_wallet) out.push(f);
          else ch = true;
          continue;
        }
        const d = f.data;
        if (d && typeof d === "object") {
          if (del(d, POP)) ch = true;
          if (Array.isArray(d.commonTips) && d.commonTips.length) { d.commonTips = []; ch = true; }
          if (Array.isArray(d.commonWindows) && d.commonWindows.length) { d.commonWindows = []; ch = true; }
          if (d.commentRemindInfo && Array.isArray(d.commentRemindInfo.infos) && d.commentRemindInfo.infos.length) { d.commentRemindInfo.infos = []; ch = true; }
          const td = d.tnData;
          if (td && typeof td === "object") {
            if (del(td, TN)) ch = true;
            if (!args.keep_wallet && filt(td, "nodes", node => !(node && Array.isArray(node.walletList)))) ch = true;
            // v11：资产栏里的「秒送」券入口
            if (filt(td, "equityList", (q) => !(q && q.functionId === "couponMiaoSong"))) ch = true;
          }
          // v11：右上角「设置」上冒出来的「工具」气泡
          const nav = d.topNavigationBar;
          if (nav && Array.isArray(nav.settingInfos)) for (const s of nav.settingInfos) if (s && s.redDot && s.redDot.bubbleText) { delete s.redDot; ch = true; }
        }
        out.push(f);
      }
      return out;
    };
    if (Array.isArray(obj.floors)) obj.floors = clean(obj.floors);
    if (obj.others && Array.isArray(obj.others.floors)) obj.others.floors = clean(obj.others.floors);
    if (del(obj, ["titleBarIconBubble", "titleBarIconBubbleHeadGp", "equityTips", "equityWindows", "equityFloatLayer"])) ch = true;
    return ch;
  }

  // 设置页：最上面加「去广告设置」入口；头像卡片里「我的生活 · 重要的人…」去掉
  function myjdSet(obj) {
    if (!Array.isArray(obj.floors)) return false;
    let ch = false;
    const menu = obj.floors.find((f) => f && f.data && Array.isArray(f.data.nodes) && f.data.nodes.some((n) => n && n.functionId === "tongyong")) ||
      obj.floors.find((f) => f && f.tnConfig && /setting_menu/.test(String(f.tnConfig.templateId || "")) && f.data && Array.isArray(f.data.nodes));
    if (menu && !menu.data.nodes.some((n) => n && n.functionId === "jdpureSetting")) {
      const ref = menu.data.nodes.find((n) => n && n.functionId === "tongyong") || menu.data.nodes[0] || {};
      menu.data.nodes.unshift({
        functionId: "jdpureSetting", icon: ref.icon || "", iconDark: ref.iconDark || ref.icon || "",
        title: { color: (ref.title && ref.title.color) || "#2e2e2e", value: "去广告设置" },
        subtitle: { color: (ref.subtitle && ref.subtitle.color) || "#848484", value: "JDPure 模块开关" },
        showRedDot: 0, redDotType: 0, updateRedDotTime: 0, jumpStyle: 1,
        jumpInfo: { jumpType: 1, needLogin: 0, jumpUrl: "https://pro.m.jd.com/jdpure/settings" }
      });
      ch = true;
    }
    for (const f of obj.floors) {
      const nodes = f && f.data && Array.isArray(f.data.nodes) ? f.data.nodes : [];
      for (const n of nodes) if (n && typeof n === "object" && "lifeInfo" in n) { delete n.lifeInfo; ch = true; }
    }
    return ch;
  }

  // 「逛」页只留「关注」分栏（底栏「逛」本身是主程序写死的，去不掉）
  function discovery(obj) {
    if (!Array.isArray(obj.indexBanner)) return false;
    const kept = obj.indexBanner.filter((b) => b && String(b.title || "").trim() === "关注");
    if (!kept.length || kept.length === obj.indexBanner.length) return false;
    kept[0].redPointStatus = 0;
    obj.indexBanner = kept; obj.defaultTabId = String(kept[0].id); obj.redShowTabId = "";
    return true;
  }
  function newCustomerHb(obj) {
    const d = obj.data;
    if (!d || typeof d !== "object") return false;
    del(d, ["popAlertInfo", "popSignInfo", "flipDownInfo", "layerConfigInfo", "layerGoldCoinCapsuleInfo", "newCustomerSignPopInfo", "popTipInfo", "guideDto", "interactiveInfoParam"]);
    d.isShow = 0; d.popHb = "0"; d.floatType = 0; d.desktopWidgetFlag = false;
    return true;
  }

  // v11：搜索页底部「京东热榜 / 今日热搜 / 数码极客…」榜单（京东和秒送的搜索页都是这个接口），「搜索发现」不动
  function hotSearchTerms(obj) {
    if (!Array.isArray(obj.data) || !obj.data.length) return false;
    obj.data = [];
    return true;
  }

  // v13：从 JSON 文本里剪掉 "key":{...}（连同一个逗号），只认对象值；找不到或结构不对就原样返回。
  //      商品页底部「您有 1 个红包即将过期，快去使用吧」黄条 = tnOverlayDataMap.BottomTipBar
  function cutKey(text, key) {
    const m = new RegExp('"' + key + '"\\s*:\\s*\\{').exec(text);
    if (!m) return text;
    let i = m.index + m[0].length, depth = 1, inStr = false;
    for (; i < text.length && depth; i++) {
      const ch = text.charCodeAt(i);
      if (inStr) { if (ch === 92) i++; else if (ch === 34) inStr = false; }
      else if (ch === 34) inStr = true;
      else if (ch === 123) depth++;
      else if (ch === 125) depth--;
    }
    if (depth) return text;
    let a = m.index, b = i;
    let j = b; while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] === ",") b = j + 1;
    else { let k = a - 1; while (k >= 0 && /\s/.test(text[k])) k--; if (text[k] === ",") a = k; else if (!(text[k] === "{" && text[j] === "}")) return text; }
    return text.slice(0, a) + text.slice(b);
  }
  // v13：商品页右上角分享键上冒出来的「领福利」气泡（分享裂变活动），分享本身不受影响
  function shareBubble(obj) {
    const d = obj.data;
    if (!d || typeof d !== "object" || !d.bubbleTextContent) return false;
    d.bubbleTextContent = ""; d.redDotStatus = 0; d.hitActivity = false; d.isHitActivity = false;
    return true;
  }

  // 秒送页（hours_home）
  function hoursHome(obj) {
    const r = obj.result;
    if (!r) return false;
    let ch = false;
    const sf = r.config && r.config.searchFloor;
    if (sf && Array.isArray(sf.data)) for (const s of sf.data) if (s && "searchWords" in s) { delete s.searchWords; ch = true; }
    // 顶部图标（floorStyle 37）和运营标签横条整排去掉
    if (filt(r, "data", (x) => x && String(x.floorStyle) !== "37" && !(x.tnConfigVO && x.tnConfigVO.businessCode === "nearby_HourlyGo_Operation_Tags") && !isAd(x))) ch = true;
    // v11：独立秒送页顶部「常点 · 首页 · 购物」去掉「常点」
    const tt = r.config && r.config.topTabFloor;
    if (tt && Array.isArray(tt.data) && tt.data.length > 1) {
      const kept = tt.data.filter((t) => !(t && String(t.tabName || t.name || "").trim() === "常点"));
      if (kept.length && kept.length !== tt.data.length) {
        if (!kept.some((t) => t && t.selectFlag)) { const home = kept.find((t) => t && String(t.tabName) === "首页"); if (home && "selectFlag" in home) home.selectFlag = 1; }
        tt.data = kept; ch = true;
      }
    }
    return ch;
  }
  // 外卖首页信息流（hours_feeds_xxxx）
  function hoursFeeds(obj) {
    const r = obj.result;
    if (!r) return false;
    let ch = false;
    // 「钓个外卖 · 再享6折 · 领券中心 · 签到领券」横条（92 / Operation_Tags）、「超级补贴」（38 / HotProductFloor）
    const isAdFloor = (x) => {
      const bc = String((x && x.tnConfigVO && x.tnConfigVO.businessCode) || "");
      return !!x && (String(x.floorStyle) === "92" || bc === "nearby_HourlyGo_Operation_Tags" || bc === "HourlyGo_HotProductFloor");
    };
    // v16：京东外卖 App 里这两层原样保留（删空会让筛选栏盖住第一家店，留空壳又多一条白条）；京东 App 的秒送页照旧去掉
    const hcf = r.homeChannelFloorVOS;
    if (!/JDWaimai/i.test(ua) && Array.isArray(hcf) && hcf.some(isAdFloor)) {
      r.homeChannelFloorVOS = hcf.filter((x) => x && !isAdFloor(x));
      ch = true;
    }
    // v11：插在店铺中间的横幅（今日特价 / 偏好助手 = type 220 CMS_Banner）、超市穿插（type 210 Retail_Hot_Products）
    if (Array.isArray(r.feedsDataList)) {
      for (const tab of r.feedsDataList) {
        if (!tab || !Array.isArray(tab.feedsDataVOList)) continue;
        const before = tab.feedsDataVOList.length;
        const kept = tab.feedsDataVOList.filter(isStoreItem);
        if (kept.length && kept.length !== before) {
          tab.feedsDataVOList = kept;
          if ("feedsTabDataSize" in tab) tab.feedsTabDataSize = typeof tab.feedsTabDataSize === "number" ? kept.length : String(kept.length); // 条数和列表对上（原来是字符串）
          ch = true;
        }
      }
    }
    return ch;
  }
  // 店铺流里插播的横幅（今日特价 / 偏好助手 = CMS_Banner）、超市穿插（Retail_Hot_Products）
  function isStoreItem(x) {
    return !!x && !/^HourlyGo_(?:CMS_Banner|Retail_Hot_Products\w*)$/.test(String((x.tnConfigVO && x.tnConfigVO.businessCode) || ""));
  }
  // v12：往下滑翻页（hours_feeds_page，第 2 页起）同样去插播；feedsTabDataSize 是累计条数，删几条就减几条
  function hoursFeedsPage(obj) {
    const r = obj.result;
    if (!r || !Array.isArray(r.data)) return false;
    const kept = r.data.filter(isStoreItem);
    const n = r.data.length - kept.length;
    if (!n || !kept.length) return false;
    r.data = kept;
    if (r.feedsTabDataSize != null && !isNaN(Number(r.feedsTabDataSize))) {
      const v = Math.max(0, Number(r.feedsTabDataSize) - n);
      r.feedsTabDataSize = typeof r.feedsTabDataSize === "number" ? v : String(v);
    }
    return true;
  }
  function wmHome(obj) {
    if (!Array.isArray(obj.floors)) return false;
    // v12：「每日赚钱 · 超级月卡 · 领券中心 · 亲密卡 · 签到领券」那一排 = newIconfloorTN
    const keepWallet = !!args.keep_wallet;
    obj.floors = obj.floors.filter((f) => f && (keepWallet || !isWalletFloor(f)) && f.mId !== "recommendfloor" && f.refId !== "newIconfloorTN");
    const TNW = keepWallet ? ["newsInfo", "cardList", "cardListStatic"] : ["newsInfo", "cardList", "cardListStatic", "walletList"];
    for (const f of obj.floors) {
      if (isCombinedMineFloor(f)) cleanCombinedMineFloor(f);
      else if (f.data?.tnData && !(keepWallet && isWalletFloor(f))) del(f.data.tnData, TNW);
    }
    return true;
  }
  function dianping(obj) {
    const d = obj.data;
    if (!d || !(d.tabList || d.searchDTO || d.wishlistDTO)) return false;
    let ch = false;
    if (d.searchDTO && del(d.searchDTO, ["searchWords"])) ch = true;
    if (d.wishlistDTO && del(d.wishlistDTO, ["bubbleTip"])) ch = true;
    if (Array.isArray(d.tabList)) {
      d.tabList = d.tabList.filter((t) => t && (t.code === "recommendation" || t.code === "find_food")).map((t) => {
        if (t.code === "recommendation" && Array.isArray(t.dpHomeFeedTabResultDTOList)) t.dpHomeFeedTabResultDTOList = t.dpHomeFeedTabResultDTOList.slice(0, 2);
        t.dpHomeBannerResultDTOList = [];
        return t;
      });
      ch = true;
    }
    return ch;
  }
  function tabHomeInfo(obj) { return obj.result ? del(obj.result, ["iconInfo", "roofTop"]) : false; }
  function floorDataForColor(obj) {
    if (!obj.CHANNEL_FLOOR_RES || !obj.CHANNEL_FLOOR_RES.itemDataMap) return false;
    obj.CHANNEL_FLOOR_RES.itemDataMap = {};
    return true;
  }

  // ───────────────────────── 本地设置页 ─────────────────────────
  // 京东「设置 → 去广告设置」打开 https://pro.m.jd.com/jdpure/settings：请求阶段直接返回页面，不连京东服务器；
  // 保存写入 Loon 持久化存储，恢复默认时重新使用插件开关。
  function settingsPage() {
    const ITEMS = [
      { k: "top_keep_tejia", n: "首页顶栏保留「特价」", d: "关掉就没有特价页" },
      { k: "top_keep_new", n: "首页顶栏保留「新品」" },
      { k: "keep_wallet", n: "「我的」页保留钱包", d: "白条、金条、银行卡、钱包那一栏，京东和京东外卖都算" }
    ];
    if (hasWalletSwitch) ITEMS.pop();
    const method = String(($request && $request.method) || "GET").toUpperCase();
    const reply = (status, type, body) => $done({
      response: { status, headers: { "Content-Type": type, "Cache-Control": "no-store" }, body },
    });
    const replySaved = (ok) => reply(ok ? 200 : 500, "application/json", JSON.stringify({ ok }));
    if (/\/jdpure\/save/.test(url) && method === "POST") {
      let inc;
      try { inc = JSON.parse(($request && $request.body) || "{}"); } catch (_) { return reply(400, "application/json", '{"ok":false}'); }
      if (!inc || typeof inc !== "object" || Array.isArray(inc)) return reply(400, "application/json", '{"ok":false}');
      const clean = {};
      for (const it of ITEMS) if (it.k in inc) clean[it.k] = Number(inc[it.k]) ? 1 : 0;
      return replySaved(writeStore(JSON.stringify(clean), SETTINGS_KEY));
    }
    if (/\/jdpure\/reset/.test(url) && method === "POST") return replySaved(writeStore(undefined, SETTINGS_KEY));
    const data = JSON.stringify({ items: ITEMS, cur: args, saved: !!saved }).replace(/</g, "\\u003c");
    const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>去广告设置</title><style>' +
      ':root{--bg:#f2f2f7;--card:#fff;--fg:#1c1c1e;--sub:#8e8e93;--line:#e5e5ea;--acc:#ff3b30}' +
      '@media(prefers-color-scheme:dark){:root{--bg:#000;--card:#1c1c1e;--fg:#f2f2f7;--line:#38383a}}' +
      '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}body{margin:0;background:var(--bg);color:var(--fg);font:16px -apple-system,"PingFang SC",sans-serif;padding:12px 16px calc(96px + env(safe-area-inset-bottom))}' +
      '.card{background:var(--card);border-radius:12px;overflow:hidden;margin-top:8px}.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-top:1px solid var(--line)}.row:first-child{border-top:0}' +
      '.d{font-size:12px;color:var(--sub);margin-top:3px}.sw{position:relative;width:51px;height:31px;flex:none}.sw input{display:none}' +
      '.sw i{position:absolute;inset:0;border-radius:31px;background:var(--line)}.sw i:after{content:"";position:absolute;left:2px;top:2px;width:27px;height:27px;border-radius:50%;background:#fff;box-shadow:0 2px 4px rgba(0,0,0,.2);transition:transform .15s}' +
      '.sw input:checked+i{background:#34c759}.sw input:checked+i:after{transform:translateX(20px)}' +
      '.bar{position:fixed;left:0;right:0;bottom:0;display:flex;gap:10px;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:var(--bg)}' +
      '.bar button{flex:1;height:46px;border:0;border-radius:12px;font-size:16px;font-weight:600;white-space:nowrap}.save{background:var(--acc);color:#fff}.reset{background:var(--card);color:var(--fg)}' +
      '.note{font-size:12px;color:var(--sub);margin:8px 4px}#toast{position:fixed;left:50%;top:40%;transform:translateX(-50%);background:rgba(0,0,0,.8);color:#fff;padding:10px 18px;border-radius:10px;font-size:14px;display:none}' +
      '</style></head><body><div class="note" id="src"></div><div class="card" id="app"></div>' +
      '<div class="note">其余去广告功能一直开着。保存后重新打开京东。钱包、京东服务和互动游戏请在 Loon 插件设置中调整。其他选项优先使用这里保存的设置，点「恢复默认」可重新使用 Loon 的设置。</div>' +
      '<div class="bar"><button class="reset" id="reset">恢复默认</button><button class="save" id="save">保存</button></div><div id="toast"></div>' +
      '<script>var D=' + data + ';var V={};D.items.forEach(function(it){V[it.k]=D.cur[it.k]?1:0});' +
      'var src=document.getElementById("src");src.textContent=D.saved?"当前用的是这里保存过的设置":"当前用的是 Loon 插件设置";' +
      'var app=document.getElementById("app");D.items.forEach(function(it){var r=document.createElement("div");r.className="row";' +
      'var t=document.createElement("div");t.textContent=it.n;if(it.d){var s=document.createElement("div");s.className="d";s.textContent=it.d;t.appendChild(s)}r.appendChild(t);' +
      'var l=document.createElement("label");l.className="sw";var cb=document.createElement("input");cb.type="checkbox";cb.checked=!!V[it.k];cb.onchange=function(){V[it.k]=cb.checked?1:0};' +
      'l.appendChild(cb);l.appendChild(document.createElement("i"));r.appendChild(l);app.appendChild(r)});' +
      'function toast(m){var t=document.getElementById("toast");t.textContent=m;t.style.display="block";setTimeout(function(){t.style.display="none"},1600)}' +
      'document.getElementById("save").onclick=function(){fetch("/jdpure/save",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(V)}).then(function(r){return r.json()}).then(function(j){toast(j.ok?"已保存，重开京东生效":"保存失败");if(j.ok)src.textContent="当前用的是这里保存过的设置"}).catch(function(){toast("保存失败：代理软件没接住请求")})};' +
      'var armed=0;document.getElementById("reset").onclick=function(){var b=this;if(!armed){armed=1;b.textContent="再点一次确认";setTimeout(function(){armed=0;b.textContent="恢复默认"},2500);return}fetch("/jdpure/reset",{method:"POST"}).then(function(r){return r.json()}).then(function(j){toast(j.ok?"已恢复默认":"恢复失败");if(j.ok)setTimeout(function(){location.reload()},900)}).catch(function(){toast("恢复失败")})};' +
      '</script></body></html>';
    return reply(200, "text/html; charset=utf-8", html);
  }
}

// 慢慢买价格查询和京东页内图表。接口流程参考用户提供的京东购物助手及其原作者。
// https://github.com/githubdulong/Script

async function jdpurePrice(isCapture, productId) {
  const storageKey = "JDPure_manmanbuy_auth";

  if (isCapture && $request.method === "POST" && (typeof $response === "undefined" || !$response)) {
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

  const body = typeof $response !== "undefined" && $response && $response.body;
  if (!productId || typeof body !== "string" || !/<body\b[^>]*>/i.test(body) || body.includes('id="jdpure-price"')) return {};

  let section;
  const stored = $persistentStore.read(storageKey);
  if (!stored) {
    section = '<p>请在 Loon 插件设置开启「捕获慢慢买认证」，再打开已登录的慢慢买 App。</p>';
  } else {
    try {
      const auth = JSON.parse(stored);
      if (!auth || !auth.c_mmbDevId) throw new Error("Missing credentials");
      const link = "https://item.jd.com/" + productId + ".html";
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

  const block = priceStyles() + '<section id="jdpure-price" aria-labelledby="jdpure-price-title">' +
    '<h2 id="jdpure-price-title">慢慢买历史价格</h2>' + section + '</section>';
  return { body: body.replace(/<body\b[^>]*>/i, (tag) => tag + block) };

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
    const plotted = entries.map((item) => {
      const current = item.Name === "当前到手价";
      const dateText = String(item.Date || "").match(/^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=\D|$)/);
      const date = current ? new Date() : dateText ? new Date(+dateText[1], +dateText[2] - 1, +dateText[3]) : new Date(String(item.Date || ""));
      const time = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
      const price = Number.parseFloat(String(item.Price ?? "").replace(/[￥¥,\s]/g, ""));
      return { item, time, price, current };
    });
    const rows = plotted.map(({ item, time }) =>
      "<tr>" + [item.Name, Number.isFinite(time) ? formatDay(time) : item.Date, item.Price, item.Difference]
        .map((value) => "<td>" + escapeHtml(value) + "</td>").join("") + "</tr>"
    ).join("");
    const points = plotted.filter(({ time, price }) => Number.isFinite(time) && Number.isFinite(price) && price >= 0)
      .sort((first, second) => first.time - second.time);
    return (points.length ? drawChart(points) : "") + '<table>' +
      "<thead><tr><th>价格类型</th><th>日期</th><th>价格</th><th>变化</th></tr></thead><tbody>" +
      rows + "</tbody></table>";
  }

  function formatDay(time) {
    return new Date(time).toISOString().slice(0, 10);
  }

  function priceStyles() {
    return `<style>
      #jdpure-price{--surface:#fff;--subtle:#f6f7f9;--line:#e4e7ec;--ink:#161b26;--muted:#545e70;--accent:#c52639;
        box-sizing:border-box;margin:12px 10px;padding:14px;border:1px solid var(--line);border-radius:16px;
        background:var(--surface);color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,sans-serif}
      #jdpure-price h2{margin:0 0 10px;color:var(--ink);font-size:16px;font-weight:650}
      #jdpure-price p{margin:6px 0;color:var(--muted)}
      #jdpure-price .jdpure-price-overview{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin:0 0 9px}
      #jdpure-price .jdpure-price-overview strong{color:var(--accent);font-size:25px;font-variant-numeric:tabular-nums}
      #jdpure-price .jdpure-price-overview span{color:var(--muted);font-size:12px}
      #jdpure-price .jdpure-price-scroll{max-width:100%;overflow-x:auto;border:1px solid var(--line);border-radius:12px;
        background:var(--subtle);-webkit-overflow-scrolling:touch}
      #jdpure-price canvas{display:block;max-width:none}
      #jdpure-price .jdpure-price-range{display:flex;gap:4px 10px;flex-wrap:wrap;justify-content:space-between;
        margin:6px 0 12px;font-size:11px;font-variant-numeric:tabular-nums}
      #jdpure-price table{width:100%;border-collapse:collapse;color:var(--ink);font-size:12px;text-align:left}
      #jdpure-price th,#jdpure-price td{padding:7px 3px;border-bottom:1px solid var(--line)}
      #jdpure-price th{color:var(--muted);font-weight:600}
      #jdpure-price td:nth-child(3){font-weight:650;font-variant-numeric:tabular-nums}
      #jdpure-price th:nth-child(n+3),#jdpure-price td:nth-child(n+3){text-align:right}
      @media (prefers-color-scheme:dark){
        #jdpure-price{--surface:#1c1f27;--subtle:#161920;--line:#333945;--ink:#f1f3f7;--muted:#b0b9c9;--accent:#ff7785}
      }
    </style>`;
  }

  function drawChart(points) {
    const data = JSON.stringify(points.map(({ time, price }) => [time, price]));
    const first = formatDay(points[0].time);
    const latest = points[points.length - 1];
    const last = formatDay(latest.time);
    const featured = points.find(({ current }) => current) || latest;
    const amount = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(featured.price);
    const overview = '<p class="jdpure-price-overview"><strong>¥' + amount + '</strong><span>' +
      (featured.current ? "当前到手价" : "最近记录 · " + last) + "</span></p>";
    const caption = '<p class="jdpure-price-range"><span>' + (first === last ? first : first + " 至 " + last) +
      '</span><span id="jdpure-price-scroll-hint" hidden>左右滑动查看日期</span></p>';
    return overview + '<div class="jdpure-price-scroll" id="jdpure-price-scroll" tabindex="0" aria-label="历史价格时间轴">' +
      '<canvas id="jdpure-price-chart" role="img" aria-label="慢慢买历史价格折线图"></canvas></div>' + caption +
      '<script>(' + renderChart.toString() + ')(' + data + ');</script>';
  }

  function renderChart(points) {
    const scroller = document.getElementById("jdpure-price-scroll");
    const canvas = document.getElementById("jdpure-price-chart");
    const context = canvas.getContext("2d");
    if (!context) return;

    const day = 86400000;
    const first = points[0][0];
    const last = points[points.length - 1][0];
    const span = last - first;
    const viewport = scroller.clientWidth;
    const width = Math.max(viewport, span ? Math.min(1200, 720 + Math.round(span / day)) : 280);
    const height = 222;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    context.scale(pixelRatio, pixelRatio);

    const left = 62, right = width - 62, top = 20, bottom = height - 36;
    const prices = points.map((point) => point[1]);
    const minimum = Math.min(...prices);
    const maximum = Math.max(...prices);
    const spread = maximum - minimum || Math.max(maximum * 0.1, 1);
    const increment = spread / 4;
    const unit = Math.pow(10, Math.floor(Math.log10(increment)));
    const step = [1, 2, 5, 10].find((scale) => scale * unit >= increment) * unit;
    const low = Math.max(0, Math.floor((minimum - step * 0.45) / step) * step);
    const high = Math.ceil((maximum + step * 0.45) / step) * step;
    const toX = (time) => span ? left + (time - first) / span * (right - left) : (left + right) / 2;
    const toY = (price) => bottom - (price - low) / (high - low) * (bottom - top);
    const styles = getComputedStyle(document.getElementById("jdpure-price"));
    const color = (name) => styles.getPropertyValue(name).trim();
    const accent = color("--accent");
    const label = color("--muted");
    const priceLabel = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 2 });
    context.font = '11px -apple-system, sans-serif';
    context.strokeStyle = color("--line");
    context.fillStyle = label;
    context.textBaseline = "middle";
    const tickCount = Math.round((high - low) / step);
    for (let index = 0; index <= tickCount; index++) {
      const value = low + index * step;
      const y = toY(value);
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.textAlign = "right";
      context.fillText("¥" + priceLabel.format(value), left - 7, y);
      context.textAlign = "left";
      context.fillText("¥" + priceLabel.format(value), right + 7, y);
    }

    // 日期间隔按实际时间分布，首尾日期始终保留。
    const intervals = span ? Math.min(Math.round(span / day), Math.max(1, Math.floor((right - left) / 98))) : 0;
    context.textAlign = "center";
    for (let index = 0; index <= intervals; index++) {
      const time = intervals ? first + Math.round(span / day * index / intervals) * day : first;
      const x = toX(time);
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
      context.fillText(new Date(time).toISOString().slice(0, 10), x, bottom + 18);
    }

    const coords = points.map(([time, price]) => [toX(time), toY(price)]);
    const drawLine = () => {
      context.moveTo(coords[0][0], coords[0][1]);
      for (const [x, y] of coords.slice(1)) context.lineTo(x, y);
    };
    if (coords.length > 1) {
      const fill = context.createLinearGradient(0, top, 0, bottom);
      fill.addColorStop(0, accent + "35");
      fill.addColorStop(1, accent + "04");
      context.beginPath();
      drawLine();
      context.lineTo(coords[coords.length - 1][0], bottom);
      context.lineTo(coords[0][0], bottom);
      context.closePath();
      context.fillStyle = fill;
      context.fill();
      context.beginPath();
      drawLine();
      context.strokeStyle = accent;
      context.lineWidth = 2.5;
      context.lineJoin = "round";
      context.stroke();
    }
    for (const [x, y] of coords) {
      context.beginPath();
      context.arc(x, y, 3.2, 0, Math.PI * 2);
      context.fillStyle = color("--surface");
      context.fill();
      context.strokeStyle = accent;
      context.lineWidth = 1.5;
      context.stroke();
    }
    if (width > viewport) {
      document.getElementById("jdpure-price-scroll-hint").hidden = false;
      scroller.scrollLeft = scroller.scrollWidth - viewport;
    }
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
}

try {
  const url = $request.url;
  const isCapture = /^https:\/\/apapia-sqk-weblogic\.manmanbuy\.com\/baoliao\/center\/menu(?:\?[^#]*)?$/i.test(url);
  const priceMatch = /^https:\/\/in\.m\.jd\.com\/product\/graphext\/(\d+)\.html(?:\?[^#]*)?$/i.exec(url);
  if (isCapture || priceMatch) {
    jdpurePrice(isCapture, priceMatch?.[1]).then((result) => $done(result), () => $done({}));
  } else {
    jdpure();
  }
} catch (_) {
  $done({});
}
