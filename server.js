const http = require("http");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8080;
const server = http.createServer();
const wss = new WebSocketServer({ noServer: true });

let agentSocket = null;
const pendingRequests = new Map();

wss.on("connection", (ws) => {
  let authenticated = false;

  ws.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (data.type === "auth") {
      authenticated = true;
      agentSocket = ws;
      ws.send(JSON.stringify({ type: "auth", status: "ok" }));
      return;
    }

    if (!authenticated) return;

    if (data.id && pendingRequests.has(data.id)) {
      const resolve = pendingRequests.get(data.id);
      pendingRequests.delete(data.id);
      resolve(data);
    }
  });

  ws.on("close", () => {
    if (agentSocket === ws) {
      agentSocket = null;
    }
  });
});

server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

server.on("request", (req, res) => {
  if (req.url === "/_health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("OK");
  }

  if (!agentSocket || agentSocket.readyState !== 1) {
    res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Tunnel agent disconnected");
  }

  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const id = crypto.randomUUID();
    const bodyBuf = Buffer.concat(chunks);
    const cleanHeaders = { ...req.headers };
    delete cleanHeaders.host;
    delete cleanHeaders.connection;
    delete cleanHeaders["content-length"];

    const timer = setTimeout(() => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id);
        if (!res.headersSent) {
          res.writeHead(504, { "Content-Type": "text/plain" });
          res.end("Gateway Timeout");
        }
      }
    }, 30000);

    pendingRequests.set(id, (respData) => {
      clearTimeout(timer);
      if (res.headersSent) return;

      const respHeaders = { ...(respData.headers || {}) };
      delete respHeaders["content-encoding"];
      delete respHeaders["transfer-encoding"];
      delete respHeaders["content-length"];

      const respBody = respData.body
        ? Buffer.from(respData.body, "base64")
        : Buffer.alloc(0);

      res.writeHead(respData.status || 200, respHeaders);
      res.end(respBody);
    });

    agentSocket.send(
      JSON.stringify({
        id,
        path: req.url || "/",
        method: req.method || "GET",
        headers: cleanHeaders,
        body: bodyBuf.length > 0 ? bodyBuf.toString("base64") : undefined
      })
    );
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Tunnel relay server running on port ${PORT}`);
});
