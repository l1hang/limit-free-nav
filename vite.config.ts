import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * 本地开发高德 Web 服务安全代理插件
 * 自动将 /api/amap/* 转发至 https://restapi.amap.com/* 并注入服务端 Key，避免前端暴露 Key 与跨域问题
 */
function amapDevProxyPlugin(amapWebServiceKey: string): Plugin {
  return {
    name: "amap-dev-proxy",
    configureServer(server) {
      server.middlewares.use("/api/amap", async (req, res, next) => {
        if (!req.url) return next();
        if (!amapWebServiceKey) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              status: "0",
              info: "未配置 AMAP_WEB_SERVICE_KEY",
            }),
          );
          return;
        }
        try {
          const targetUrl = new URL(`https://restapi.amap.com${req.url}`);
          targetUrl.searchParams.set("key", amapWebServiceKey);
          const upstream = await fetch(targetUrl.toString());
          const body = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(body);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              status: "0",
              info: "高德接口代理请求失败",
              detail: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    base: "./",
    plugins: [
      react(),
      tailwindcss(),
      amapDevProxyPlugin(env.AMAP_WEB_SERVICE_KEY || ""),
    ],
    server: {
      host: true,
      port: 5173,
    },
  };
});
