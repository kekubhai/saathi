// Share one build on the selected private Wi-Fi network, never the project tree.
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { BlockList } = require("node:net");
const host = process.argv[2];
const network = Object.values(os.networkInterfaces())
  .flat()
  .find((x) => x.address === host && x.family === "IPv4");
if (!network || !/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
  throw Error("Choose a private local IPv4 address");
const clients = new BlockList();
clients.addSubnet(host, Number(network.cidr.split("/")[1]));
const apk = path.join(__dirname, "..", "downloads", "Saathi.apk");
const { size } = fs.statSync(apk);
http
  .createServer((req, res) => {
    if (
      !clients.check(req.socket.remoteAddress) ||
      req.url !== "/Saathi.apk" ||
      !["HEAD", "GET"].includes(req.method)
    ) {
      res.writeHead(404).end();
      return;
    }
    const range = req.headers.range;
    let start = 0,
      end = size - 1;
    if (range) {
      const parts = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (
        !parts ||
        Number(parts[1]) >= size ||
        (parts[2] && Number(parts[2]) < Number(parts[1]))
      ) {
        res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
        return;
      }
      start = Number(parts[1]);
      if (parts[2]) end = Math.min(end, Number(parts[2]));
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="Saathi.apk"',
      "Content-Length": end - start + 1,
      "Cache-Control": "no-store",
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "http://" + host + ":8081",
    });
    if (req.method === "HEAD") return res.end();
    const file = fs.createReadStream(apk, { start, end });
    file.on("error", () => res.destroy());
    res.on("close", () => file.destroy());
    file.pipe(res);
  })
  .listen(8082, host, () => console.log("http://" + host + ":8082/Saathi.apk"));
