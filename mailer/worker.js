// Kowari mailer: the Pages app posts { to, subject, html, text } over its service binding.
const FROM = { email: "kowari@visiostudioworks.com", name: "Kowari" };

export default {
  async fetch(request, env) {
    // Health check for Admin → Status: is the email binding there? (sends nothing)
    if (request.method === "GET" && new URL(request.url).pathname === "/health") {
      return Response.json({ ok: Boolean(env.EMAIL && typeof env.EMAIL.send === "function"), from: FROM.email });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    let message;
    try {
      message = await request.json();
    } catch {
      return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }
    const { to, subject, html, text, replyTo } = message;
    if (typeof to !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !text) {
      return Response.json({ ok: false, error: "Missing or invalid fields" }, { status: 400 });
    }
    try {
      const result = await env.EMAIL.send({ to, from: FROM, subject, html, text, ...(replyTo ? { replyTo } : {}) });
      return Response.json({ ok: true, messageId: result.messageId });
    } catch (err) {
      return Response.json({ ok: false, code: err.code || "E_UNKNOWN", error: err.message }, { status: 502 });
    }
  },
};
