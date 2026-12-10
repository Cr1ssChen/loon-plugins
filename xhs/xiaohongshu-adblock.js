/**
 * @author fmz200
 * @function 小红书去广告、净化、解除下载限制、画质增强等
 * @date 2026-06-05 16:00:00
 */

(() => {
  const url = $request.url;
  const body = $response.body;
  if (typeof body !== "string" || !body) return $done({});
  try {
    let obj = JSON.parse(body);
    if (!obj || typeof obj !== "object" || Array.isArray(obj) || obj.success === false) return $done({});
    const original = JSON.stringify(obj);

    if (url.includes("/search/banner_list")) {
      obj.data = {};
    }

    if (url.includes("/search/hot_list")) {
      // 热搜列表
      obj.data.items = [];
    }

    if (url.includes("/search/hint")) {
      // 搜索栏填充词
      obj.data.hint_words = [];
    }

    if (url.includes("/search/trending?")) {
      // 搜索栏
      obj.data.queries = [];
      obj.data.hint_word = {};
    }

    if (url.includes("/search/notes?")) {
      // 搜索结果
      if (obj.data.items?.length > 0) {
        obj.data.items = obj.data.items.filter((i) => i.model_type === "note");
      }
    }

    if (url.includes("/system_service/config?")) {
      // 整体配置
      const item = ["app_theme", "loading_img", "splash", "store"];
      if (obj.data) {
        for (let i of item) {
          delete obj.data[i];
        }
      }
    }

    if (url.includes("/system_service/splash_config")) {
      // 开屏广告
      if (obj?.data?.ads_groups?.length > 0) {
        for (let i of obj.data.ads_groups) {
          i.start_time = 3818332800; // Unix 时间戳 2090-12-31 00:00:00
          i.end_time = 3818419199; // Unix 时间戳 2090-12-31 23:59:59
          if (i?.ads?.length > 0) {
            for (let ii of i.ads) {
              ii.start_time = 3818332800; // Unix 时间戳 2090-12-31 00:00:00
              ii.end_time = 3818419199; // Unix 时间戳 2090-12-31 23:59:59
            }
          }
        }
      }
    }

    if (url.includes("/note/imagefeed?") || url.includes("/note/feed?")) {

      // 信息流 图片
      if (obj?.data?.length > 0) {
        if (obj.data[0]?.note_list?.length > 0) {
          for (let item of obj.data[0].note_list) {
            if (item?.media_save_config) {
              // 水印开关
              item.media_save_config.disable_save = false;
              item.media_save_config.disable_watermark = true;
              item.media_save_config.disable_weibo_cover = true;
            }
            if (item?.share_info?.function_entries?.length > 0) {
              // 下载限制
              const addItem = {type: "video_download"};
              let func = item.share_info.function_entries[0];
              if (func?.type !== "video_download") {
                // 向数组开头添加对象
                item.share_info.function_entries.unshift(addItem);
              }
            }
            // 新版下载限制
            if (Array.isArray(item.function_switch)) {
              item.function_switch.forEach(item => {
                if (item?.type === 'image_download') {
                  item.enable = true;
                }
              });
            }
            // 复制权限
            const options = item.note_text_press_options;
            if (Array.isArray(options)) {
              const hasCopy = options.some(item => item.key === 'copy');
              if (!hasCopy) {
                options.push({
                  key: 'copy',
                  extra: ''
                });
              }
            }

            // 处理帖子引用的标签
            if (item.hash_tag) {
              item.hash_tag = item.hash_tag.filter(tag => tag.type !== "interact_vote");
            }
          }

          const images_list = obj.data[0].note_list[0].images_list;
          // 画质增强
          obj.data[0].note_list[0].images_list = imageEnhance(JSON.stringify(images_list));
          // 保存无水印信息
          $persistentStore.write(JSON.stringify(images_list), "fmz200.xiaohongshu.feed.rsp");
          console.log('已存储无水印信息♻️');
        }
      }
    }

    if (url.includes("/note/live_photo/save")) {
      const cached = readCachedArray("fmz200.xiaohongshu.feed.rsp");
      const videos = cached.flatMap(images => {
        const media = images?.live_photo?.media;
        const url = media?.stream?.h265?.[0]?.master_url;
        return typeof url === "string" && url && images?.live_photo_file_id
          ? [{ file_id: images.live_photo_file_id, video_id: media.video_id, url }] : [];
      });
      if (!videos.length) return $done({});
      if (Array.isArray(obj.data?.datas)) replaceUrlContent(obj.data.datas, videos);
      else obj = { code: 0, success: true, msg: "fmz200创建响应体成功", data: { datas: videos } };
    }

    if (url.includes("/note/widgets")) {
      const item = ["cooperate_binds", "generic", "note_next_step", "widget_list"];
      if (obj?.data) {
        for (let i of item) {
          delete obj.data[i];
        }
      }
    }

    if (url.includes("/v3/note/videofeed?")) {
      // 信息流 视频
      if (obj?.data?.length > 0) {
        for (let item of obj.data) {
          if (item?.media_save_config) {
            // 水印
            item.media_save_config.disable_save = false;
            item.media_save_config.disable_watermark = true;
            item.media_save_config.disable_weibo_cover = true;
          }
          if (item?.share_info?.function_entries?.length > 0) {
            // 下载限制
            const addItem = {type: "video_download"};
            let func = item.share_info.function_entries[0];
            if (func?.type !== "video_download") {
              // 向数组开头添加对象
              item.share_info.function_entries.unshift(addItem);
            }
          }
        }
      }
    }

    // 信息流 视频
    if (url.includes("/v4/note/videofeed")) {
      let videoData = [];
      if (obj.data?.length > 0) {
        for (let item of obj.data) {
          // 强制开启权限
          if (item?.media_save_config) {
            item.media_save_config.disable_save = false;
            item.media_save_config.disable_watermark = true;
            item.media_save_config.disable_weibo_cover = true;
          }

          // 处理 function_switch (修复按钮置灰)
          if (item?.function_switch?.length > 0) {
            for (let switchItem of item.function_switch) {
              if (switchItem.type === "video_download") {
                switchItem.enable = true;
                if (switchItem.reason) delete switchItem.reason;
              }
            }
          }

          // 添加下载按钮（如果未存在）
          if (item?.share_info?.function_entries?.length > 0) {
            const hasDownload = item.share_info.function_entries.some(entry => entry.type === "video_download");
            if (!hasDownload) {
              console.log(`添加下载按钮: ${item.id}`);
              item.share_info.function_entries.push({type: "video_download"});
            }
          }

          // 提取最佳视频流 (修复逻辑：分辨率相同优先选码率高的)
          const h265List = item?.video_info_v2?.media?.stream?.h265 || [];
          const h264List = item?.video_info_v2?.media?.stream?.h264 || [];

          const selectedStream = selectBestStream(h265List, h264List);
          // 存入缓存数组
          if (item?.id && selectedStream?.master_url) {
            const data = {
              id: item.id,
              url: selectedStream.master_url
            };
            console.log(`提取成功 ➜ ${item.id} → ${selectedStream.stream_desc}`);
            videoData.push(data);
            console.log(`[缓存] ID:${item.id} | 规格:${selectedStream.quality_type} | 码率:${selectedStream.avg_bitrate}`);
          } else {
            console.log(`未找到可用视频: ${item.id}`);
          }
        }
        // 写入本地持久化缓存
        $persistentStore.write(JSON.stringify(videoData), "redBookVideoFeed");
        console.log(`已缓存普通视频 ${videoData.length} 条`);
      }
    }

    // 视频保存请求
    if (url.includes("/v10/note/video/save")) {
      const videoFeed = readCachedArray("redBookVideoFeed");
      if (obj.data?.note_id !== "" && videoFeed?.length > 0) {
        for (let item of videoFeed) {
          if (item.id === obj.data.note_id) {
            obj.data.download_url = item.url;
          }
        }
      }
      // 解除下载限制
      if (obj.data?.disable) {
        delete obj.data.disable;
        delete obj.data.msg;
        obj.data.status = 2;
      }
    }

    if (url.includes("/v4/followfeed")) {
      // 关注列表
      if (obj?.data?.items?.length > 0) {
        // recommend_user 可能感兴趣的人
        obj.data.items = obj.data.items.filter((i) => !["recommend_user"].includes(i.recommend_reason));
      }
    }

    // 首页兼容旧的 data 数组和 data.items，参考 MbaoWang/Stash-Rules。
    if (/\/api\/sns\/v\d+\/homefeed(?:[\/?]|$)/.test(url)) {
      if (Array.isArray(obj.data)) obj.data = filterHomeFeed(obj.data);
      else if (Array.isArray(obj.data?.items)) obj.data.items = filterHomeFeed(obj.data.items);
    }

    // 加载评论区
    if (url.includes("/api/sns/v5/note/comment/list?")) {
      replaceRedIdWithFmz200(obj.data);
      let livePhotos = [];
      let commentVideos = [];
      let note_id = "";
      if (obj.data?.comments?.length > 0) {
        note_id = obj.data.comments[0].note_id;
        for (const comment of obj.data.comments) {
          // comment_type: 0-文字，2-图片/live，3-表情包，5-视频
          fixCommentType(comment);
          extractLivePhotos(comment.pictures, livePhotos, comment.id);

          // 子评论处理
          if (comment.sub_comments?.length > 0) {
            for (const sub_comment of comment.sub_comments) {
              fixCommentType(sub_comment);
              extractLivePhotos(sub_comment.pictures, livePhotos, comment.id, "_sub");
            }
          }

          // 评论视频处理
          if (comment?.videos?.length > 0) {
            for (const video of comment.videos) {
              if (video?.video_id && video?.video_info) {
                try {
                  const videoObj = JSON.parse(video.video_info);
                  // 选择最佳画质
                  const streams = selectBestStream(videoObj?.stream?.h265, videoObj?.stream?.h264);
                  if (streams?.master_url) {
                    commentVideos.push({
                      videId: video.video_id,
                      videoUrl: streams.master_url,
                      commentId: comment.id,
                      noteId: note_id,
                      width: streams.width,
                      height: streams.height,
                      bitrate: streams.video_bitrate,
                      hdr: streams.hdr_type === 1
                    });
                  }
                } catch (e) {
                  console.log("评论视频处理出错", e);
                }
              }
            }
          }

        }
      }
      console.log("本次note_id：" + note_id);
      // 存储评论实况照片
      if (livePhotos.length > 0) {
        let commitsRsp;
        const commitsCache = $persistentStore.read("fmz200.xiaohongshu.comments.rsp");

        if (!commitsCache) {
          commitsRsp = {noteId: note_id, livePhotos: livePhotos};
        } else {
          commitsRsp = JSON.parse(commitsCache);
          console.log("缓存note_id：" + commitsRsp.noteId);
          if (commitsRsp.noteId === note_id) {
            console.log("增量数据");
            commitsRsp.livePhotos = deduplicateLivePhotos(commitsRsp.livePhotos.concat(livePhotos));
          } else {
            console.log("更换数据");
            commitsRsp = {noteId: note_id, livePhotos: livePhotos};
          }
        }

        $persistentStore.write(JSON.stringify(commitsRsp), "fmz200.xiaohongshu.comments.rsp");
      }

      // 存储评论视频信息
      if (commentVideos.length > 0) {
        let videosCache;
        const commitsCache = $persistentStore.read("fmz200.xiaohongshu.comments.videos.rsp");
        if (!commitsCache) {
          videosCache = {noteId: note_id, videos: commentVideos};
        } else {
          videosCache = JSON.parse(commitsCache);
          console.log("[commentVideos]缓存note_id：" + videosCache.noteId);
          if (videosCache.noteId === note_id) {
            console.log("[commentVideos]增量数据");
            videosCache.videos = deduplicateLivePhotos(videosCache.videos.concat(commentVideos));
          } else {
            console.log("[commentVideos]更换数据");
            videosCache = {noteId: note_id, videos: commentVideos};
          }
        }

        $persistentStore.write(JSON.stringify(videosCache), "fmz200.xiaohongshu.comments.videos.rsp");
      }
    }

    // 下载评论区live图/评论区视频
    if (url.includes("/api/sns/v1/interaction/comment/video/download?")) {
      const commitsCache = $persistentStore.read("fmz200.xiaohongshu.comments.rsp");
      const commitsVideoCache = $persistentStore.read("fmz200.xiaohongshu.comments.videos.rsp");

      console.log("目标video_id：" + obj.data.video.video_id);
      if (commitsCache) {
        let commitsRsp = JSON.parse(commitsCache);
        if (commitsRsp.livePhotos.length > 0 && obj.data?.video) {
          for (const item of commitsRsp.livePhotos) {
            // console.log("缓存video_id：" + item.videId);
            if (item.videId === obj.data.video.video_id) {

              obj.data.video.video_url = item.videoUrl;
              break;
            }
          }
        }
      } else if (commitsVideoCache){
        let commitsVideoRsp = JSON.parse(commitsVideoCache);
        if (commitsVideoRsp.videos.length > 0 && obj.data?.video) {
          for (const item of commitsVideoRsp.videos) {
            // console.log("缓存video_id：" + item.videId);
            if (item.videId === obj.data.video.video_id) {

              obj.data.video.video_url = item.videoUrl;
              break;
            }
          }
        }
      } else {
        console.log(`没有[${obj.data?.video.video_id}]的无水印地址`);
      }
    }

    const result = JSON.stringify(obj);
    return $done(result === original ? {} : { body: result });
  } catch (_) {
    return $done({});
  }

  function readCachedArray(key) {
    const value = JSON.parse($persistentStore.read(key) || "[]");
    return Array.isArray(value) ? value : [];
  }

  function filterHomeFeed(items) {
    return items.filter(item => {
      if (!item || typeof item !== "object") return true;
      const ads = item.ads_info;
      const hasAds = ads === true || (typeof ads === "string" && !/^(?:|\{\}|\[\]|null|false)$/i.test(ads.trim())) ||
        (ads && typeof ads === "object" && Object.keys(ads).length > 0);
      const icon = item.card_icon;
      const labels = Array.isArray(icon) ? icon : [icon];
      const hasPaidIcon = labels.some(entry => [entry, entry?.text, entry?.name, entry?.type].some(label =>
        typeof label === "string" && /^(?:广告|赞助|带货|商品|advert(?:isement)?|sponsor(?:ed)?|goods)$/i.test(label.trim())));
      if (item.model_type === "live_v2" || item.is_ads === true || hasAds || hasPaidIcon ||
          (Array.isArray(item.note_attributes) && item.note_attributes.includes("goods"))) return false;
      if (item.related_ques) delete item.related_ques;
      return true;
    });
  }

  // 小红书画质增强：加载2K分辨率的图片
  function imageEnhance(jsonStr) {
    if (!jsonStr) {
      console.error("jsonStr is undefined or null");
      return [];
    }

    const imageQuality = $persistentStore.read("fmz200.xiaohongshu.imageQuality");
    console.log(`Image Quality: ${imageQuality}`);
    if (imageQuality === "original") { // 原始分辨率，PNG格式的图片，占用空间比较大
      console.log("画质设置为-原始分辨率");
      jsonStr = jsonStr.replace(/\?imageView2\/2[^&]*(?:&redImage\/frame\/0)/, "?imageView2/0/format/png&redImage/frame/0");
    } else { // 高像素输出
      console.log("画质设置为-高像素输出");
      const regex1 = /imageView2\/2\/w\/\d+\/format/g;
      jsonStr = jsonStr.replace(regex1, `imageView2/2/w/2160/format`);

      const regex2 = /imageView2\/2\/h\/\d+\/format/g;
      jsonStr = jsonStr.replace(regex2, `imageView2/2/h/2160/format`);
    }
    console.log('图片画质增强完成✅');

    try {
      return JSON.parse(jsonStr);
    } catch (e) {
      console.error("JSON parsing error: ", e);
      return [];
    }
  }

  function replaceUrlContent(collectionA, collectionB) {
    console.log('替换无水印的URL');
    // 匹配常见视频格式（扩展名到查询参数之前的部分）
    const videoBaseRegex = /(.*\.(mp4|mov|webm|m3u8|ts|avi|mkv|flv))/i;

    collectionA.forEach(itemA => {
      const itemB = collectionB.find(itemB => itemB.file_id === itemA.file_id);
      if (itemB) {

        if (itemA.url !== "") {
          const match = itemB.url.match(videoBaseRegex);
          itemA.url = match ? match[1] : itemB.url;
        } else {
          itemA.url = itemB.url;
        }
        itemA.author = "@fmz200"
      }
    });
  }

  function deduplicateLivePhotos(livePhotos) {
    const seen = new Map();
    livePhotos = livePhotos.filter(item => {
      if (seen.has(item.videId)) {
        return false;
      }
      seen.set(item.videId, true);
      return true;
    });
    return livePhotos;
  }

  function replaceRedIdWithFmz200(obj) {
    if (Array.isArray(obj)) {
      obj.forEach(item => replaceRedIdWithFmz200(item));
    } else if (typeof obj === 'object' && obj !== null) {
      if ('red_id' in obj) {
        obj.fmz200 = obj.red_id; // 创建新属性fmz200
        delete obj.red_id; // 删除旧属性red_id
      }
      Object.keys(obj).forEach(key => {
        replaceRedIdWithFmz200(obj[key]);
      });
    }
  }

  /**
   * 从流列表中选择最佳流（优先 H265，降级 H264）
   * @param {Array} h265List - H265 流列表
   * @param {Array} h264List - H264 流列表
   * @returns {Object|null} - 选中的流对象或 null
   */
  function selectBestStream(h265List, h264List) {
    // 排序函数：优先分辨率面积，其次平均码率
    const sortStream = (a, b) => {
      const resA = (a.width || 0) * (a.height || 0);
      const resB = (b.width || 0) * (b.height || 0);
      if (resB !== resA) return resB - resA;
      return (b.avg_bitrate || 0) - (a.avg_bitrate || 0);
    };

    const selectFromList = (list) => {
      if (!Array.isArray(list) || list.length === 0) return null;
      const sorted = list.filter(v => !!v.master_url).sort(sortStream);
      return sorted.length > 0 ? sorted[0] : null;
    };

    return selectFromList(h265List) || selectFromList(h264List);
  }

  /**
   * 修复评论类型（3->2, 1->0）
   * @param {Object} comment - 评论对象
   */
  function fixCommentType(comment) {
    if (comment.comment_type === 3) {
      comment.comment_type = 2;
      console.log(`修改评论类型：3->2`);
    }
    if (comment.media_source_type === 1) {
      comment.media_source_type = 0;
      console.log(`修改媒体类型：1->0`);
    }
  }

  /**
   * 从图片列表中提取live照片
   * @param {Array} pictures - 图片列表
   * @param {Array} livePhotos - live照片数组（会被修改）
   * @param {string} commentId - 评论ID（用于日志）
   * @param {string} prefix - 日志前缀
   */
  function extractLivePhotos(pictures, livePhotos, commentId, prefix = "") {
    if (!pictures?.length > 0) return;
    console.log(`${prefix}comment_id: ` + commentId);
    for (const picture of pictures) {
      if (picture.video_id) {
        const picObj = JSON.parse(picture.video_info);
        const bestStream = selectBestStream(picObj.stream?.h265, picObj.stream?.h264);
        if (bestStream?.master_url) {
          console.log(`${prefix}video_id：` + picture.video_id);
          livePhotos.push({
            videId: picture.video_id,
            videoUrl: bestStream.master_url
          });
        }
      }
    }
  }
})();
