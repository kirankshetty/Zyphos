import nodemailer from "nodemailer";

// Whether this server really sends email (EMAIL_DELIVERY):
//   on (unset)  production: send normally.
//   off         dev servers, local .env: emails are logged, never sent. The dev database is a copy
//               of production, including its email settings and real recipients.
//   allowlist   like off, except recipients listed in EMAIL_ALLOWED_RECIPIENTS really get the email
//               (test inboxes on a dev server). Other recipients are dropped from the email.
// EMAIL_ALLOWED_RECIPIENTS: comma-separated domains (example.org, also matches its subdomains) or
// exact addresses (me@gmail.com). Also used by App Studio's preview (server/app-email.ts).
export type DeliveryMode = "on" | "off" | "allowlist";
const rawMode = String(process.env.EMAIL_DELIVERY ?? "").trim().toLowerCase();
export const deliveryMode: DeliveryMode = rawMode === "off" ? "off" : rawMode === "allowlist" ? "allowlist" : "on";
export const emailDeliveryEnabled = deliveryMode !== "off";

const allowed = String(process.env.EMAIL_ALLOWED_RECIPIENTS ?? "")
  .split(/[,\s]+/).map((s) => s.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);

/** The bare address of "Name <a@b.c>" or "a@b.c", lower-case. */
export function bareAddress(value: string): string {
  const m = String(value).match(/<([^>]+)>/);
  return (m ? m[1] : String(value)).trim().toLowerCase();
}

/** Listed in EMAIL_ALLOWED_RECIPIENTS (an exact address, or its domain or a parent domain). */
export function isAllowedRecipient(address: string): boolean {
  const a = bareAddress(address);
  const at = a.lastIndexOf("@");
  if (at < 1) return false;
  const domain = a.slice(at + 1);
  return allowed.some((x) => (x.includes("@") ? x === a : domain === x || domain.endsWith(`.${x}`)));
}
export const hasAllowedRecipients = () => allowed.length > 0;

type AddressInput = string | { address?: string; name?: string } | Array<string | { address?: string; name?: string }> | undefined | null;
function addresses(v: AddressInput): string[] {
  const list = Array.isArray(v) ? v : v ? [v] : [];
  return list.flatMap((x: any) => (typeof x === "string" ? x.split(",") : [x?.address ?? ""])).map((s) => s.trim()).filter(Boolean);
}

// sendMail() results carry how many recipients really got the email, so callers can tell
// "sent" from "logged only": info.zyphosDelivered / info.zyphosHeld.
export type ZyphosSendInfo = { zyphosDelivered: number; zyphosHeld: number; zyphosMode: DeliveryMode };

export function createMailTransport(options: any): nodemailer.Transporter {
  const noSend = nodemailer.createTransport({ jsonTransport: true });
  if (deliveryMode === "on") {
    const real = nodemailer.createTransport(options);
    const send = real.sendMail.bind(real);
    (real as any).sendMail = async (mail: nodemailer.SendMailOptions) => {
      const n = addresses(mail.to as any).length + addresses(mail.cc as any).length + addresses(mail.bcc as any).length;
      const info = await send(mail);
      return Object.assign(info, { zyphosDelivered: n, zyphosHeld: 0, zyphosMode: deliveryMode });
    };
    return real;
  }

  const real = deliveryMode === "allowlist" ? nodemailer.createTransport(options) : null;
  return {
    sendMail: async (mail: nodemailer.SendMailOptions) => {
      const fields = { to: addresses(mail.to as any), cc: addresses(mail.cc as any), bcc: addresses(mail.bcc as any) };
      const all = [...fields.to, ...fields.cc, ...fields.bcc];
      if (real) {
        const keep = (list: string[]) => list.filter(isAllowedRecipient);
        const kept = { to: keep(fields.to), cc: keep(fields.cc), bcc: keep(fields.bcc) };
        const n = kept.to.length + kept.cc.length + kept.bcc.length;
        const held = all.length - n;
        if (n > 0) {
          const info = await real.sendMail({
            ...mail,
            to: kept.to.length ? kept.to : undefined,
            cc: kept.cc.length ? kept.cc : undefined,
            bcc: kept.bcc.length ? kept.bcc : undefined,
          });
          if (held) console.log(`[email] EMAIL_DELIVERY=allowlist: sent to ${n}, held back ${held} recipient(s) not in EMAIL_ALLOWED_RECIPIENTS`);
          return Object.assign(info, { zyphosDelivered: n, zyphosHeld: held, zyphosMode: deliveryMode });
        }
        console.log(`[email] EMAIL_DELIVERY=allowlist: not sent, no recipient is in EMAIL_ALLOWED_RECIPIENTS (${held}), subject="${mail.subject ?? ""}"`);
      } else {
        console.log(`[email] EMAIL_DELIVERY=off: not sent (${all.length} recipient(s)), subject="${mail.subject ?? ""}"`);
      }
      const info = await noSend.sendMail(mail);
      return Object.assign(info, { zyphosDelivered: 0, zyphosHeld: all.length, zyphosMode: deliveryMode });
    },
    verify: async () => (real ? real.verify() : true),
    close: () => real?.close(),
  } as unknown as nodemailer.Transporter;
}
