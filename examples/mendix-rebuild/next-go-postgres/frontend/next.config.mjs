const origin = process.env.API_ORIGIN ?? "http://127.0.0.1:39141";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error("Configure the local API origin explicitly");
export default { async rewrites() { return [{ source: "/api/:path*", destination: `${origin}/:path*` }]; } };
