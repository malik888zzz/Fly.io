const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");
});

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "auth") {
        ws.send(JSON.stringify({ type: "auth_ok", ok: true }));
        return;
      }
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
        return;
      }
      ws.send(JSON.stringify({ type: "ack", ok: true }));
    } catch {
      ws.send(raw);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Relay server running on port ${PORT}`);
});
