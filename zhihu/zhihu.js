// 2026-01-19 20:50:00

(() => {
  const url = $request.url;
  const isReaderStream = /^https:\/\/api\.zhihu\.com\/(?:simple-)?next-render\/?(?:\?|$)/.test(url);
  const query = isReaderStream ? url.split("#", 1)[0] : "";
  const isAnswerStream = /[?&]type=answer(?:&|$)/.test(query);
  if (typeof $response === "undefined") {
    const scene = query.match(/([?&]scenes=)([^&]*)/);
    if ($request.method === "GET" && isAnswerStream && scene && !/^(?:question|question_feed)$/.test(scene[2])) {
      return $done({ url: url.replace(scene[0], scene[1] + "question") });
    }
    return $done({});
  }
  const body = $response.body;
  if (typeof body !== "string" || !body) return $done({});
  try {
    const json = losslessJSON(body);
    const obj = json.value;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return $done({});
    const original = JSON.stringify(obj);

    const detail = url.match(/^https:\/\/(?:api|page-info)\.zhihu\.com\/(answers|articles|pins)\/v\d+\/\d+\/?(?:\?|$)/);
    if (detail) {
      cleanContentDetail(obj, detail[1]);
      if (detail[1] === "articles") {
        delete obj.third_business;
        delete obj.ad_info;
      }
    } else if (/^https:\/\/api\.zhihu\.com\/search_v\d+\/?(?:\?|$)/.test(url)) {
      if (Array.isArray(obj.data)) {
        obj.data = obj.data.filter(item => !isFeedPromotion(item));
      }
    } else if (/^https:\/\/api\.zhihu\.com\/people\/(?:self|homepage_entry_v\d+)\/?(?:\?|$)/.test(url)) {
      // RedCognitio：个人主页分别通过 vip_info 和 kvip_info 下发两个会员入口。
      for (const membership of [obj.vip_info, obj.kvip_info]) {
        if (!membership || typeof membership !== "object" || Array.isArray(membership)) continue;
        for (const key of Object.keys(membership)) {
          if (/^entrance(?:_|$)/.test(key)) delete membership[key];
        }
      }
      if (url.includes("/people/homepage_entry_")) removeProfilePromotions(obj);
    } else if (url.includes("/api/cloud/config/all")) {
      // 全局配置
      if (obj?.data?.configs?.length > 0) {
        for (let i of obj.data.configs) {
          if (i?.configKey === "feed_gray_theme") {
            if (i?.configValue) {
              i.configValue.start_time = 3818332800; // Unix 时间戳 2090-12-31 00:00:00
              i.configValue.end_time = 3818419199; // Unix 时间戳 2090-12-31 23:59:59
              i.status = false;
            }
          } else if (i?.configKey === "feed_top_res") {
            // 首页顶部背景图
            if (i?.configValue) {
              i.configValue.start_time = 3818332800; // Unix 时间戳 2090-12-31 00:00:00
              i.configValue.end_time = 3818419199; // Unix 时间戳 2090-12-31 23:59:59
            }
          }
        }
      }
    } else if (url.includes("/api/v4/answers")) {
      delete obj.data;
      delete obj.paging;
    } else if (url.includes("/api/v4/articles")) {
      const item = ["ad_info", "paging", "recommend_info"];
      item.forEach((i) => {
        delete obj[i];
      });
    } else if (url.includes("/appcloud2.zhihu.com/v3/config")) {
      delete obj.config.hp_channel_tab;
      if (obj?.config) {
        if (obj.config?.homepage_feed_tab) {
          obj.config.homepage_feed_tab.tab_infos = obj.config.homepage_feed_tab.tab_infos.filter((i) => {
            if (i.tab_type === "activity_tab") {
              i.start_time = "3818332800"; // Unix 时间戳 2090-12-31 00:00:00
              i.end_time = "3818419199"; // Unix 时间戳 2090-12-31 23:59:59
              return true;
            } else {
              return false;
            }
          });
        }
        if (obj.config?.zombie_conf) {
          obj.config.zombie_conf.zombieEnable = false;
        }
        if (obj.config?.gray_mode) {
          obj.config.gray_modeenable = false;
          obj.config.gray_mode.start_time = "3818332800"; // Unix 时间戳 2090-12-31 00:00:00
          obj.config.gray_mode.end_time = "3818419199"; // Unix 时间戳 2090-12-31 23:59:59
        }
        if (obj.config?.zhcnh_thread_sync) {
          obj.config.zhcnh_thread_sync.LocalDNSSetHostWhiteList = [];
          obj.config.zhcnh_thread_sync.isOpenLocalDNS = "0";
          obj.config.zhcnh_thread_sync.ZHBackUpIP_Switch_Open = "0";
          obj.config.zhcnh_thread_sync.dns_ip_detector_operation_lock = "1";
          obj.config.zhcnh_thread_sync.ZHHTTPSessionManager_setupZHHTTPHeaderField = "1";
        }
        obj.config.zvideo_max_number = 1;
        obj.config.is_show_followguide_alert = false;
      }
    } else if (url.includes("/commercial_api/app_float_layer")) {
      // 悬浮图标
      if (obj?.feed_egg) {
        delete obj.feed_egg;
      }
    } else if (url.includes("/feed/render/tab/config")) {
      // 首页二级标签 白名单 live直播 edu人工智能AI
      if (obj?.selected_sections?.length > 0) {
        obj.selected_sections = obj.selected_sections.filter((i) => ["recommend", "section"]?.includes(i?.tab_type));
      }
    } else if (url.includes("/moments_v3")) {
      if (Array.isArray(obj.data)) {
        obj.data = obj.data.filter(item => !item?.title?.includes("为您推荐") && !isFeedPromotion(item));
      }
    } else if (url.includes("/next-bff")) {
      if (obj?.data?.length > 0) {
        obj.data = obj.data.filter(
          (i) =>
            !(
              i?.origin_data?.type?.includes("ad") ||
              i?.origin_data?.resource_type?.includes("ad") ||
              i?.origin_data?.next_guide?.title?.includes("推荐")
            )
        );
      }
    } else if (url.includes("/next-data")) {
      if (obj?.data?.data?.length > 0) {
        obj.data.data = obj.data.data.filter((i) => !(i?.type?.includes("ad") || i?.data?.answer_type?.includes("PAID")));
      }
    } else if (isReaderStream) {
      if (Array.isArray(obj.data)) {
        const questionID = isAnswerStream && /[?&]collection_type=question(?:&|$)/.test(query)
          ? query.match(/[?&]collection_id=(\d+)(?:&|$)/)?.[1] : undefined;
        obj.data = obj.data.filter(item => {
          const content = item?.target || item;
          const type = content?.type || item?.type;
          if (isAnswerStream && (type === "article" || type === "pin")) return false;
          const itemQuestionID = json.number(content?.question?.id ?? content?.question_id);
          if (questionID && type === "answer" && /^\d+$/.test(String(itemQuestionID)) && String(itemQuestionID) !== questionID) return false;
          return !isFeedPromotion(item) && !hasPromotion(item?.adjson);
        });
        for (const item of obj.data) {
          if (["answer", "article", "pin"].includes(item?.type)) {
            cleanContentDetail(item, item.type + "s");
          }
        }
      }
    } else if (/^https:\/\/api\.zhihu\.com\/next-content-render\/?(?:\?|$)/.test(url)) {
      cleanContentSegments(obj);
    } else if (url.includes("/questions/")) {
      // 问题回答列表
      delete obj.ad_info;
      if (obj.data && typeof obj.data === "object") delete obj.data.ad_info;
      delete obj.query_info;
      if (obj?.data?.length > 0) {
        obj.data = obj.data.filter(item => !isFeedPromotion(item));
      }
    } else if (url.includes("/root/tab")) {
      // 首页一级标签 白名单
      if (obj?.tab_list?.length > 0) {
        obj.tab_list = obj.tab_list.filter((i) => ["follow", "hot", "recommend"]?.includes(i?.tab_type));
      }
    } else if (url.includes("/topstory/hot-lists/everyone-seeing")) {
      // 热榜信息流
      if (obj?.data?.data?.length > 0) {
        // 合作推广
        obj.data.data = obj.data.data.filter((i) => !i.target?.metrics_area?.text?.includes("合作推广"));
      }
    } else if (url.includes("/topstory/hot-lists/total")) {
      // 热榜排行榜
      if (obj?.data?.length > 0) {
        // 品牌甄选
        obj.data = obj.data.filter((i) => !i.hasOwnProperty("ad"));
      }
    } else if (url.includes("/topstory/recommend")) {
      cleanRecommendation(obj, json.number);
    } else if (new RegExp("^https:\\/\\/api\\.zhihu\\.com\\/comment_v5\\/(?:answers|articles|pins)\\/\\d+\\/root_comment\\/?(?:[?#]|$)").test(url)) {
      if (obj.plugin_info?.plugin_asset) delete obj.plugin_info;
      if (Array.isArray(obj.ad_plugin_infos) && obj.ad_plugin_infos.length) obj.ad_plugin_infos = [];
    }

    if (JSON.stringify(obj) === original) return $done({});
    return $done({ body: json.stringify(obj) });
  } catch (_) {
    return $done({});
  }

  function cleanContentDetail(obj, kind) {
    delete obj.float_search_word;
    delete obj.top_hot_comment;
    // 可莉处理三种详情的 ring_info，ddgksf2013 额外定位了 third_business.ring。
    delete obj.ring_info;
    if (obj.third_business && typeof obj.third_business === "object") {
      delete obj.third_business.ring;
      if (kind === "answers" && obj.third_business.related_queries?.queries?.length > 0) {
        obj.third_business.related_queries.queries = [];
      }
    }

    cleanContentSegments(obj.structured_content);
    cleanContentSegments(obj.structured_content_vip);
  }

  function cleanContentSegments(content) {
    if (!Array.isArray(content?.segments)) return;
    // ZhiFlow 确认 free_column_card 是正文末尾的专栏入口。
    const promotionCard = /^(?:free_column_card|ad_creative|ad_card|advert_card|commercial_card|promotion_card)$/i;
    content.segments = content.segments.filter(segment => segment?.type !== "card" ||
      ![segment.card?.card_type, segment.subtype].some(type => promotionCard.test(type || "")));
  }

  function removeProfilePromotions(node) {
    const hidden = ["会员好礼", "付费咨询"];
    for (const [key, value] of Object.entries(node)) {
      if (Array.isArray(value)) {
        node[key] = value.filter(item => ![item?.title, item?.name, item?.text, item?.label]
          .some(label => typeof label === "string" && hidden.includes(label.trim())));
        node[key].forEach(item => {
          if (item && typeof item === "object") removeProfilePromotions(item);
        });
      } else if (value && typeof value === "object") {
        removeProfilePromotions(value);
      }
    }
  }

  function cleanRecommendation(obj, exactNumber) {
    // 新旧推荐列表的广告字段参考 Gjf-fff/RejectAD。
    const listKeys = ["data", "dataV1"].filter(key => Array.isArray(obj[key]));
    const ids = item => {
      const extra = item?.extra;
      const business = asObject(extra?.business_ext_map);
      const scm = asObject(item?.unify_content?.scm);
      return [extra?.content_id, business.contentId, business.contentToken, scm.content_id, scm.content_token]
        .filter(id => (typeof id === "string" && id !== "") || typeof id === "number")
        .map(id => String(exactNumber(id)));
    };
    const adIds = new Set();
    const candidates = new Map(listKeys.map(key => [key, obj[key].map(item => {
      const ad = isFeedPromotion(item);
      const keys = ids(item);
      if (ad) keys.forEach(id => adIds.add(id));
      return { item, ad, keys };
    })]));
    for (const key of listKeys) {
      const next = [];
      for (const { item, ad, keys } of candidates.get(key)) {
        if (ad || keys.some(id => adIds.has(id))) continue;
        if (key === "data" && item) {
          if (item.type === "common_card") {
            const card = item.common_card;
            if (item.extra?.type === "drama" || item.promotion_extra) continue;
            const video = card?.feed_content?.video;
            const videoID = item.extra?.type === "zvideo" ? getUrlParamValue(video?.customized_page_url, "videoID") : undefined;
            if (video && videoID) video.id = videoID;
          } else if (typeof item.type === "string" && item.type.includes("aggregation_card")) continue;
        }
        if (Array.isArray(item?.children)) {
          // 可莉：推荐流中只删除圈子组件，保留所在的普通内容卡。
          item.children = item.children.filter(child => child?.id !== "ring");
        }
        next.push(item);
      }
      obj[key] = next;
    }
  }

  function isFeedPromotion(item) {
    const extra = item?.extra;
    const content = item?.unify_content;
    const biz = asObject(content?.biz_ext);
    const rec = asObject(content?.rec);
    const legacyBiz = asObject(extra?.business_ext_map);
    const card = item?.common_card;
    // RUCU6 的广告和盐选标记取自卡片标签，不检查文章标题或正文。
    const markedAd = hasCardBadge(card?.footline?.elements, /^(?:广告|商业推广|赞助广告)$/);
    const markedSelection = hasCardBadge(card?.feed_content?.source_line?.elements,
      /^(?:(?:知乎)?[盐严]选(?:会员|推荐|专栏|故事|内容|好文|精选|推广)?|会员推荐)(?:$|[\s·｜|])/);
    const legacySelectionIcon = Array.isArray(card?.footline?.elements) && card.footline.elements.some(element =>
      element?.icon?.image_url === "https://pic2.zhimg.com/80/v2-c46fc8ec4c4e9ffc8f846ae0d8158a80_1440w.png");
    const commercial = asObject(rec.RetrievalInfo).commercial_promotion_rpc_extra;
    const adType = /^(?:ad|feed_advert|short_advert|externalad|AdCard|ZhiPlusCard|BusinessCard|MarketCard|market_card|RecommendedProductsCard)$/i;
    if (markedAd || [item?.type, item?.object?.type].some(type => adType.test(type || "")) ||
        hasPromotion(extra?.promotion) || hasPromotion(biz.promotion) || hasPromotion(commercial) ||
        [legacyBiz.deliver_type, biz.deliver_type, rec.deliver_type].includes("ZPlus") ||
        rec.source_type === "TS_SOURCE_EXTRA_PROMOTION" ||
        (Array.isArray(content?.tags) && content.tags.some(tag => tag?.code === "commercial_content_plugin_ad_tag"))) return true;

    // 哲也和 RedCognitio 的明确付费标记，保留已购和免费内容。
    const target = item?.target || item?.object || item?.answer || content?.content_info || item || {};
    const paid = asObject(target.paid_info || item?.paid_info);
    if (target.is_free === true || target.has_purchased === true || target.is_purchased === true ||
        item?.is_free === true || item?.has_purchased === true || item?.is_purchased === true ||
        paid.has_purchased === true) return false;
    return markedSelection || legacySelectionIcon || extra?.type === "SvipActivity" ||
      [legacyBiz.deliver_type, biz.deliver_type, rec.deliver_type].some(type => /^paid$/i.test(type || "")) ||
      [legacyBiz.contentType, legacyBiz.content_type, content?.content_info?.content_type].some(type => /^KM_PAID_CONTENT$/i.test(type || "")) ||
      /^paid(?:_|$)/i.test(target.answer_type || "") ||
      target.label_info?.type === "purchase_required" ||
      (item?.type === "knowledge_ad" && (target.card_type === "knowledge_vip" ||
        /^(?:album_paid_column|paid_column_chapter)$/.test(target.commodity_type || ""))) ||
      [item?.url, target.url, item?.action?.parameter].some(isPaidShareLink);
  }

  function isPaidShareLink(value) {
    if (typeof value !== "string") return false;
    try { value = decodeURIComponent(value); } catch (_) {}
    return /^(?:route_url=)?https:\/\/oia\.zhihu\.com\/km_paid_content\/share(?:[/?#]|$)/i.test(value);
  }

  function hasCardBadge(elements, pattern) {
    return Array.isArray(elements) && elements.some(element => {
      const label = element?.text?.panel_text;
      return typeof label === "string" && pattern.test(label.trim());
    });
  }

  function asObject(value) {
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (_) { return {}; }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  }

  function hasPromotion(value) {
    if (typeof value === "string") {
      value = value.trim();
      if (/^(?:|null|false)$/i.test(value)) return false;
      try { value = JSON.parse(value); }
      catch (_) { return true; } // 部分上游用非 JSON 字符串作为推广标记。
    }
    if (typeof value === "string") return value.trim().length > 0;
    if (value === true) return true;
    const marker = asObject(value);
    return marker.is_card !== false && Object.keys(marker).length > 0;
  }

  function getUrlParamValue(url, queryName) {
    if (typeof url !== "string" || !url.includes("?")) return undefined;
    return Object.fromEntries(
      url
        .substring(url.indexOf("?") + 1)
        .split("&")
        .map((pair) => pair.split("="))
    )[queryName];
  }

  // 大整数保留代码沿用本仓库 Reddit 脚本。
  function losslessJSON(text) {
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
      value: parse(text),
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
})();
