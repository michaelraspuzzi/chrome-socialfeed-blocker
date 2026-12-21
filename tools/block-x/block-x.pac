// Blocks x.com and twitter.com for every app on this Mac that uses the system proxy setting
// (the Claude app's browser pane, Safari, most Mac apps). Port 9 has nothing listening, so the
// connection fails. Everything else connects directly.
// Chrome with Site Blocker skips this file (the extension sets Chrome's proxy to direct).
function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  var blocked = ["x.com", "twitter.com"];
  for (var i = 0; i < blocked.length; i++) {
    if (host === blocked[i] || shExpMatch(host, "*." + blocked[i])) return "PROXY 127.0.0.1:9";
  }
  return "DIRECT";
}
