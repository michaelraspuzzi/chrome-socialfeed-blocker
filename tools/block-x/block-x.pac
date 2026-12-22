// Blocks x.com and twitter.com for every app on this Mac that uses the system proxy setting
// (the Claude app's browser pane, Safari, most Mac apps). Port 9 has nothing listening, so the
// connection fails. Everything else connects directly.
// Chrome with Site Blocker skips this file (the extension sets Chrome's proxy to direct).
function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  // X's official page for one embedded post: no home feed there. A proxy rule only sees the site
  // name, not the page, so posts on x.com itself can't be let through without the feed.
  if (host === "platform.twitter.com") return "DIRECT";
  var blocked = ["x.com", "twitter.com"];
  for (var i = 0; i < blocked.length; i++) {
    if (host === blocked[i] || shExpMatch(host, "*." + blocked[i])) return "PROXY 127.0.0.1:9";
  }
  return "DIRECT";
}
