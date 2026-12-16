/**
 * 生产环境边缘函数模板（兼容 Cloudflare Pages / EdgeOne Pages Functions）
 * 部署时在控制台环境变量配置 AMAP_WEB_SERVICE_KEY 即可零服务器运行
 */
export async function onRequest(context: {
  request: Request;
  env: { AMAP_WEB_SERVICE_KEY?: string };
  params: { path?: string | string[] };
}): Promise<Response> {
  const apiKey = context.env.AMAP_WEB_SERVICE_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ status: '0', info: 'Missing AMAP_WEB_SERVICE_KEY' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const incomingUrl = new URL(context.request.url);
  const pathPart = Array.isArray(context.params.path)
    ? context.params.path.join('/')
    : context.params.path || '';

  const targetUrl = new URL(`https://restapi.amap.com/${pathPart}`);
  incomingUrl.searchParams.forEach((value, key) => {
    targetUrl.searchParams.set(key, value);
  });
  targetUrl.searchParams.set('key', apiKey);

  const upstream = await fetch(targetUrl.toString());
  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=30',
    },
  });
}
