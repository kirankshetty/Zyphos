import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { HandbookPanel } from "@/components/handbook-panel";

// Runs a page that Claude wrote in App Studio (see server/app-runtime.ts).
//
// The page is a full HTML document shown with srcDoc in an iframe sandboxed WITHOUT
// allow-same-origin: it gets an opaque origin, so it cannot read the Zyphos session,
// cookies, storage or DOM, or call the API itself. window.zyphos (injected below) posts
// requests to this component, which calls /api/app-runtime with the user's own session.

type Props = {
  appId: string;
  env: "draft" | "live";
  document: string;
  params?: Record<string, string>;
  onNavigate: (pageKey: string, params: Record<string, string>) => void;
  onError?: (message: string) => void;
  className?: string;
  title?: string;
  /** Page keys this user may open (standalone apps with a chosen set of pages); all when omitted. */
  allowedPages?: string[];
  /** Standalone apps: zyphos.signOut() signs the user out. */
  onSignOut?: () => void;
  /** App Studio preview: act as one of the app's roles (key). */
  viewAs?: string | null;
};

/** The user's roles and permissions in the app (server/app-rbac.ts). */
export type AppAccess = { full: boolean; roles: { key: string; name: string }[]; actions: string[]; pages: string[]; appRoles: { key: string; name: string }[]; command?: boolean; switchCompany?: boolean; users?: boolean };

/** unit: the sub-company the person works in (zyphos.scope), whose roles copy applies. */
export function useAppAccess(appId: string, env: "draft" | "live", viewAs?: string | null, unit?: string | null) {
  const qs = [viewAs ? `as=${encodeURIComponent(viewAs)}` : "", unit ? `unit=${encodeURIComponent(unit)}` : ""].filter(Boolean).join("&");
  return useQuery<AppAccess>({
    queryKey: ["app-access", appId, env, viewAs ?? "", unit ?? ""],
    queryFn: () => http("GET", `/api/app-runtime/${encodeURIComponent(appId)}/${env}/access${qs ? `?${qs}` : ""}`),
    staleTime: 30_000,
  });
}

function bridgeScript(params: Record<string, string>, allowedPages: string[] | undefined, standalone: boolean, access: AppAccess): string {
  const p = JSON.stringify(params).replace(/</g, "\\u003c");
  const allowed = JSON.stringify(allowedPages ?? null).replace(/</g, "\\u003c");
  const acc = JSON.stringify({ full: access.full, roles: access.roles, actions: access.actions, command: !!access.command, switchCompany: !!access.switchCompany, users: !!access.users }).replace(/</g, "\\u003c");
  return `<script>(function () {
  var seq = 0, pending = {};
  function call(method, args) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      parent.postMessage({ __zyphos: 1, id: id, method: method, args: args || [] }, "*");
    });
  }
  window.addEventListener("message", function (e) {
    if (e.source !== parent) return;
    var d = e.data;
    if (!d || d.__zyphos !== 1 || !d.reply || !pending[d.id]) return;
    var p = pending[d.id]; delete pending[d.id];
    if (d.error) p.reject(new Error(d.error)); else p.resolve(d.result);
  });
  // Storage is not available in the sandbox: keep page code that uses it from crashing.
  function memoryStorage() {
    var m = {};
    return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }, clear: function () { m = {}; }, key: function (i) { return Object.keys(m)[i] || null; },
      get length() { return Object.keys(m).length; } };
  }
  ["localStorage", "sessionStorage"].forEach(function (name) {
    try { window[name].getItem("x"); } catch (_) {
      try { Object.defineProperty(window, name, { value: memoryStorage(), configurable: true }); } catch (_) {}
    }
  });
  var A = window.ZYPHOS_APP || { pages: [] };
  var allowed = ${allowed};
  if (allowed && A.pages) A.pages = A.pages.filter(function (pg) { return allowed.indexOf(pg.key) >= 0; });
  window.zyphos = {
    app: { name: A.name, description: A.description },
    page: A.page,
    pages: A.pages || [],
    params: ${p},
    me: function () { return call("me"); },
    data: {
      list: function (c, o) { return call("data.list", [c, o || {}]); },
      get: function (c, id) { return call("data.get", [c, id]); },
      create: function (c, f) { return call("data.create", [c, f]); },
      update: function (c, id, f) { return call("data.update", [c, id, f]); },
      remove: function (c, id) { return call("data.remove", [c, id]); }
    },
    agent: function (a, input) { return call("agent", [a, input]); },
    email: function (m) { return call("email", [m || {}]); },
    integration: function (i, o) { return call("integration", [i, o || {}]); },
    files: {
      upload: function (o) { return call("files.upload", [o || {}]); },
      list: function (o) { return call("files.list", [o || {}]); },
      get: function (id) { return call("files.get", [id]); },
      open: function (id, o) { return call("files.open", [id, o || {}]); },
      remove: function (id) { return call("files.remove", [id]); }
    },
    company: {
      get: function () { return call("company.get"); },
      update: function (id, f) { return call("company.update", [id, f || {}]); },
      setLogo: function (id, file) { return call("company.setLogo", [id, file]); },
      addSubCompany: function (f) { return call("company.addSub", [f || {}]); }
    },
    // The company's users (administrators, or roles with an action marked users) and, for
    // administrators, its roles & permissions. Live app only.
    users: {
      list: function () { return call("users.list"); },
      create: function (f) { return call("users.create", [f || {}]); },
      update: function (id, f) { return call("users.update", [id, f || {}]); },
      invite: function (id) { return call("users.invite", [id]); }
    },
    roles: {
      get: function () { return call("roles.get"); },
      save: function (model) { return call("roles.save", [model || {}]); },
      reset: function () { return call("roles.reset"); }
    },
    guests: {
      invite: function (o) { return call("guests.invite", [o || {}]); },
      list: function () { return call("guests.list"); },
      revoke: function (id) { return call("guests.revoke", [id]); },
      resend: function (id, o) { return call("guests.resend", [id, o || {}]); }
    },
    handbook: {
      list: function () { return call("handbook.list"); },
      search: function (q) { return call("handbook.search", [String(q || "")]); },
      track: function (key, recordId) { return call("handbook.track", [key, recordId || ""]); },
      run: function (key, step, recordId, inputs) { return call("handbook.run", [key, step, recordId || "", inputs || {}]); }
    },
    command: {
      info: function () { return call("command.info"); },
      ask: function (text, o) { return call("command.ask", [String(text || ""), o || {}]); },
      run: function (id) { return call("command.run", [id]); },
      cancel: function (id) { return call("command.cancel", [id]); },
      undo: function (id) { return call("command.undo", [id]); },
      report: function (r) { return call("command.report", [r || {}]); },
      download: function (r, format) { return call("command.download", [r || {}, format || "xlsx"]); },
      saveReport: function (spec) { return call("command.saveReport", [spec || {}]); },
      history: function () { return call("command.history"); }
    },
    // Which sub-company the person works in: its handbooks (copies of the company's, or its own)
    // apply to handbook and Command Centre calls. null: the company itself.
    scope: {
      list: function () { return call("scope.list"); },
      get: function () { return call("scope.get"); },
      set: function (id) { return call("scope.set", [id || null]); }
    },
    navigate: function (k, params) { return call("navigate", [k, params || {}]); },
    toast: function (m, o) { return call("toast", [String(m), o || {}]); },
    standalone: ${standalone ? "true" : "false"},
    signOut: function () { return call("signOut"); },
    access: ${acc},
    can: function (action) { return window.zyphos.access.full || window.zyphos.access.actions.indexOf(String(action)) >= 0; }
  };
  function report(msg) {
    msg = String(msg || "");
    if (!msg || msg === "Script error.") return; // cross-origin library noise, no details
    parent.postMessage({ __zyphos: 1, id: 0, method: "error", args: [msg.slice(0, 600)] }, "*");
  }
  window.addEventListener("error", function (e) { report((e.message || "Error") + (e.lineno ? " (line " + e.lineno + ")" : "")); });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason; report("Unhandled promise rejection: " + (r && r.message ? r.message : r));
  });
})();</script>`;
}

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(s);
}

async function http(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method, credentials: "include",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
  return data;
}

const NO_ACCESS: AppAccess = { full: false, roles: [], actions: [], pages: [], appRoles: [] };

export function AppFrame({ appId, env, document: doc, params = {}, onNavigate, onError, className, title, allowedPages: assigned, onSignOut, viewAs }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const { toast } = useToast();
  // The sub-company the person works in (zyphos.scope): every call then reads and writes its data,
  // under its roles copy and handbooks. Kept while the app is open in this tab, across its pages.
  const unitKey = `zyphos-unit:${appId}:${env}`;
  const [unit, setUnitState] = useState<string | null>(() => { try { return sessionStorage.getItem(unitKey) || null; } catch { return null; } });
  const unitRef = useRef(unit);
  unitRef.current = unit;
  const setUnit = (id: string | null) => {
    try { if (id) sessionStorage.setItem(unitKey, id); else sessionStorage.removeItem(unitKey); } catch { /* storage off */ }
    unitRef.current = id;
    setUnitState(id);
  };
  const setUnitRef = useRef(setUnit);
  setUnitRef.current = setUnit;
  const accessQuery = useAppAccess(appId, env, viewAs, unit);
  // A remembered sub-company the person may no longer use: back to their own company.
  useEffect(() => { if (unit && accessQuery.isError) setUnit(null); }, [unit, accessQuery.isError]); // eslint-disable-line react-hooks/exhaustive-deps
  const access = accessQuery.data ?? (accessQuery.isError ? NO_ACCESS : null);
  // Pages the user may open: their app roles' pages, within the pages assigned to them.
  const allowedPages = useMemo(() => {
    if (!access || access.full) return assigned;
    return assigned ? assigned.filter((k) => access.pages.includes(k)) : access.pages;
  }, [access, (assigned ?? []).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const paramsKey = JSON.stringify(params);
  const srcDoc = useMemo(
    () => (access ? doc.replace("<!--ZYPHOS_RUNTIME-->", () => bridgeScript(params, allowedPages, !!onSignOut, access)) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, paramsKey, (allowedPages ?? []).join(","), access],
  );
  const handlers = useRef({ onNavigate, onError, onSignOut, allowedPages });
  handlers.current = { onNavigate, onError, onSignOut, allowedPages };


  useEffect(() => {
    const base = `/api/app-runtime/${encodeURIComponent(appId)}/${env}`;
    const as = viewAs ? `as=${encodeURIComponent(viewAs)}` : "";
    const withAsOnly = (url: string) => (as ? `${url}${url.includes("?") ? "&" : "?"}${as}` : url);
    // Every call works in the chosen sub-company, if any.
    const withAs = (url: string) => {
      const v = withAsOnly(url);
      const u = unitRef.current;
      return u ? `${v}${v.includes("?") ? "&" : "?"}unit=${encodeURIComponent(u)}` : v;
    };
    const col = (c: unknown) => `${base}/records/${encodeURIComponent(String(c))}`;
    const withUnit = withAs;

    // zyphos.email({ attachments }): pages may pass a Blob/File, ArrayBuffer or typed array as
    // content (they survive postMessage); the server takes base64, so convert them here.
    async function withEncodedAttachments(m: any): Promise<any> {
      if (!m || typeof m !== "object" || m.attachments == null) return m;
      const list = Array.isArray(m.attachments) ? m.attachments : [m.attachments];
      const attachments = await Promise.all(list.map(async (a: any) => {
        const c = a?.content;
        if (c instanceof Blob) return { ...a, filename: a.filename ?? (c as File).name, contentType: a.contentType ?? (c.type || undefined), content: toBase64(new Uint8Array(await c.arrayBuffer())) };
        if (c instanceof ArrayBuffer) return { ...a, content: toBase64(new Uint8Array(c)) };
        if (ArrayBuffer.isView(c)) return { ...a, content: toBase64(new Uint8Array(c.buffer, c.byteOffset, c.byteLength)) };
        return a;
      }));
      return { ...m, attachments };
    }

    async function run(method: string, args: any[]): Promise<unknown> {
      switch (method) {
        case "me": return http("GET", withAs(`${base}/me`));
        case "data.list": {
          const [c, o = {}] = args;
          const qs = new URLSearchParams();
          if (o.limit) qs.set("limit", String(o.limit));
          if (o.order) qs.set("order", String(o.order));
          if (o.mine) qs.set("mine", "1");
          if (o.where && typeof o.where === "object") qs.set("where", JSON.stringify(o.where));
          return http("GET", withAs(`${col(c)}?${qs}`));
        }
        case "data.get": return http("GET", withAs(`${col(args[0])}/${encodeURIComponent(String(args[1]))}`));
        case "data.create": return http("POST", withAs(col(args[0])), args[1] ?? {});
        case "data.update": return http("PATCH", withAs(`${col(args[0])}/${encodeURIComponent(String(args[1]))}`), args[2] ?? {});
        case "data.remove": return http("DELETE", withAs(`${col(args[0])}/${encodeURIComponent(String(args[1]))}`));
        case "agent": return http("POST", withAs(`${base}/agents/${encodeURIComponent(String(args[0]))}/run`), { input: args[1] });
        case "email": return http("POST", withAs(`${base}/email`), await withEncodedAttachments(args[0] ?? {}));
        case "files.upload": {
          const o = args[0] ?? {};
          const f = o.file ?? o.content;
          let content = f, name = o.name, contentType = o.contentType;
          if (f instanceof Blob) {
            content = toBase64(new Uint8Array(await f.arrayBuffer()));
            name = name ?? (f as File).name;
            contentType = contentType ?? (f.type || undefined);
          } else if (f instanceof ArrayBuffer) content = toBase64(new Uint8Array(f));
          else if (ArrayBuffer.isView(f)) content = toBase64(new Uint8Array(f.buffer, f.byteOffset, f.byteLength));
          return http("POST", withAs(`${base}/files`), { name, content, contentType, collection: o.collection, recordId: o.recordId, folder: o.folder });
        }
        case "files.list": {
          const o = args[0] ?? {};
          const qs = new URLSearchParams();
          for (const k of ["collection", "recordId", "folder"]) if (o[k]) qs.set(k, String(o[k]));
          return http("GET", withAs(`${base}/files${qs.toString() ? `?${qs}` : ""}`));
        }
        case "files.get": {
          const res = await fetch(withAs(`${base}/files/${encodeURIComponent(String(args[0]))}/content`), { credentials: "include" });
          if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || `Request failed (${res.status})`);
          return await res.blob();
        }
        case "files.open": {
          const url = withAs(`${base}/files/${encodeURIComponent(String(args[0]))}/content${args[1]?.download ? "?download=1" : ""}`);
          window.open(url, "_blank", "noopener");
          return null;
        }
        case "files.remove": return http("DELETE", withAs(`${base}/files/${encodeURIComponent(String(args[0]))}`));
        case "company.get": return http("GET", withAs(`${base}/company`));
        case "company.update": return http("PATCH", withAs(`${base}/company/${encodeURIComponent(String(args[0]))}`), args[1] ?? {});
        case "company.setLogo": {
          const f = args[1];
          let content = f?.content ?? f, name = f?.name, contentType = f?.contentType;
          if (f instanceof Blob) { content = toBase64(new Uint8Array(await f.arrayBuffer())); name = (f as File).name ?? "logo.png"; contentType = f.type || undefined; }
          return http("POST", withAs(`${base}/company/${encodeURIComponent(String(args[0]))}/logo`), { name, content, contentType });
        }
        case "company.addSub": return http("POST", withAs(`${base}/company-subs`), args[0] ?? {});
        case "users.list": return http("GET", withAs(`${base}/users`));
        case "users.create": return http("POST", withAs(`${base}/users`), args[0] ?? {});
        case "users.update": return http("PATCH", withAs(`${base}/users/${encodeURIComponent(String(args[0]))}`), args[1] ?? {});
        case "users.invite": return http("POST", withAs(`${base}/users/${encodeURIComponent(String(args[0]))}/invite`), {});
        case "roles.get": return http("GET", withAs(`${base}/roles`));
        case "roles.save": return http("PUT", withAs(`${base}/roles`), { model: args[0] ?? {} });
        case "roles.reset": return http("DELETE", withAs(`${base}/roles`));
        case "guests.invite": return http("POST", withAs(`${base}/guests`), args[0] ?? {});
        case "guests.list": return http("GET", withAs(`${base}/guests`));
        case "guests.revoke": return http("POST", withAs(`${base}/guests/${encodeURIComponent(String(args[0]))}/revoke`), {});
        case "guests.resend": return http("POST", withAs(`${base}/guests/${encodeURIComponent(String(args[0]))}/resend`), args[1] ?? {});
        case "integration": return http("POST", withAs(`${base}/integrations/${encodeURIComponent(String(args[0]))}/call`), {
          variables: args[1]?.variables ?? {}, payload: args[1]?.payload,
        });
        case "handbook.list": return http("GET", withUnit(`${base}/handbook`));
        case "handbook.search": return http("GET", withUnit(`${base}/handbook/search?q=${encodeURIComponent(String(args[0] ?? ""))}`));
        case "handbook.track": return http("GET", withUnit(`${base}/handbook/${encodeURIComponent(String(args[0]))}/track${args[1] ? `?recordId=${encodeURIComponent(String(args[1]))}` : ""}`));
        case "handbook.run": return http("POST", withUnit(`${base}/handbook/${encodeURIComponent(String(args[0]))}/steps/${encodeURIComponent(String(args[1]))}/run`), { recordId: args[2] || undefined, inputs: args[3] ?? {} });
        case "command.info": return http("GET", withUnit(`${base}/command`));
        case "command.ask": return http("POST", withUnit(`${base}/command`), { text: args[0], history: Array.isArray(args[1]?.history) ? args[1].history : [] });
        case "command.run": return http("POST", withUnit(`${base}/command/${encodeURIComponent(String(args[0]))}/run`), {});
        case "command.cancel": return http("POST", withUnit(`${base}/command/${encodeURIComponent(String(args[0]))}/cancel`), {});
        case "command.undo": return http("POST", withUnit(`${base}/command/${encodeURIComponent(String(args[0]))}/undo`), {});
        case "command.report": return http("POST", withUnit(`${base}/command/report`), args[0] ?? {});
        case "command.saveReport": return http("POST", withUnit(`${base}/command/reports`), { spec: args[0] ?? {} });
        case "command.history": return http("GET", withUnit(`${base}/command/history`));
        case "scope.list": {
          const d = await http("GET", withUnit(`${base}/handbook`));
          return { units: d.units ?? [], unit: d.unit ?? null };
        }
        case "scope.get": return unitRef.current;
        case "scope.set": {
          const id = args[0] ? String(args[0]) : null;
          if (id) {
            const d = await http("GET", withAsOnly(`${base}/handbook`));
            const u = (d.units ?? []).find((x: any) => x.id === id || (x.code && x.code === id.toUpperCase().replace(/[^A-Z0-9]/g, "")));
            if (!u) throw new Error("That isn't one of this company's sub-companies.");
            setUnitRef.current(u.id);
            return u.id;
          }
          setUnitRef.current(null);
          return null;
        }
        case "command.download": {
          // The file is fetched and saved here, by the Zyphos page, with the user's session.
          const format = args[1] === "csv" ? "csv" : "xlsx";
          const res = await fetch(withUnit(`${base}/command/report`), { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(args[0] ?? {}), format }) });
          if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || `Request failed (${res.status})`);
          const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `report.${format}`;
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
          return { name };
        }
        case "navigate": {
          const p: Record<string, string> = {};
          for (const [k, v] of Object.entries(args[1] ?? {})) p[k] = String(v);
          const allowed = handlers.current.allowedPages;
          if (allowed && !allowed.includes(String(args[0]))) throw new Error("You don't have access to that page.");
          handlers.current.onNavigate(String(args[0]), p);
          return null;
        }
        case "signOut":
          if (!handlers.current.onSignOut) throw new Error("Sign out is not available here");
          handlers.current.onSignOut();
          return null;
        case "toast": {
          const variant = args[1]?.variant;
          toast({ title: String(args[0]).slice(0, 300), variant: variant === "error" ? "destructive" : undefined });
          return null;
        }
        case "error":
          handlers.current.onError?.(String(args[0]));
          return null;
        default:
          throw new Error(`Unknown zyphos call ${method}`);
      }
    }

    async function onMessage(e: MessageEvent) {
      const frame = ref.current;
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data;
      if (!d || d.__zyphos !== 1 || d.reply || typeof d.method !== "string") return;
      let result: unknown, error: string | undefined;
      try {
        result = await run(d.method, Array.isArray(d.args) ? d.args : []);
      } catch (err: any) {
        error = err?.message || String(err);
      }
      if (d.id) frame.contentWindow?.postMessage({ __zyphos: 1, reply: true, id: d.id, result, error }, "*");
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [appId, env, toast, viewAs]);

  if (!access) return <div className={className ?? "w-full h-full bg-white"} data-testid="app-frame-loading" />;
  return (
    <>
    <iframe
      key={unit ?? "home"}
      ref={ref}
      srcDoc={srcDoc}
      title={title ?? "App page"}
      sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
      className={className ?? "w-full h-full border-0 bg-white"}
      data-testid="app-frame"
    />
    <HandbookPanel appId={appId} env={env} viewAs={viewAs ?? undefined} unit={unit} onUnit={setUnit} />
    </>
  );
}
