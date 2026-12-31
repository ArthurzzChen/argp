import { createHash } from "node:crypto";

const CONTACT_TO = "sales@argptech.com";
// Resend's shared sender only delivers to the Resend account's own address,
// so the Resend account must be registered with CONTACT_TO.
const CONTACT_FROM = "Website contact form <onboarding@resend.dev>";
const SUBJECT_PREFIX = "[argp.online]";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readField(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

export async function POST(request: Request) {
  let data: Record<string, unknown>;
  try {
    data = Object(await request.json());
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }

  const name = readField(data.name, 100)?.replace(/\s+/g, " ");
  const email = readField(data.email, 254);
  const needs = readField(data.needs, 5000);
  // "website" is a hidden field that only bots fill in.
  if (!name || !email || !emailPattern.test(email) || !needs || data.website) {
    return Response.json({ ok: false }, { status: 400 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("Contact form: RESEND_API_KEY is not set");
    return Response.json({ ok: false }, { status: 503 });
  }

  // Retrying the same enquiry after a timeout must not deliver it twice.
  const idempotencyKey = createHash("sha256")
    .update(JSON.stringify([name, email, needs]))
    .digest("hex");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        from: CONTACT_FROM,
        to: [CONTACT_TO],
        reply_to: email,
        subject: `${SUBJECT_PREFIX} ${name}`,
        text: `Name / 姓名: ${name}\nEmail: ${email}\n\nMessage / 需求:\n${needs}`,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      console.error("Contact form: Resend refused the mail", response.status, await response.text());
      return Response.json({ ok: false }, { status: 502 });
    }
  } catch (error) {
    console.error("Contact form: could not reach Resend", error);
    return Response.json({ ok: false }, { status: 502 });
  }

  return Response.json({ ok: true });
}
