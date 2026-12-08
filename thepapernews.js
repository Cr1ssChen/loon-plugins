// Loon http-request 脚本，对应插件中的 URL 复写，可单独使用。
const adRequest = /^https?:\/\/adpai\.thepaper\.cn\/.+&ad=/;

if (adRequest.test($request.url)) {
  $done();
} else {
  $done({});
}
