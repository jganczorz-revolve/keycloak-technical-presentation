import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { ACCOUNT_CONSOLE, account, type UserPermission } from "./account";
import { createRecord, listRecords, notesPath, parseRecordLink, recordLink, recordPath, type RecordDetail, type RecordRef, type RecordSummary } from "./api";
import { claims } from "./http";
import { UmaClient, type LogEntry } from "./uma";

const TEST_USERS = [
  { email: "alice@demo.com", who: "Alice, patient", owns: "Blood test results 2026, Vaccination record" },
  { email: "bob@demo.com", who: "Dr Bob, physician", owns: "Bob's allergy list" },
];

type Scope = "read" | "write";
const SCOPES: Scope[] = ["read", "write"];

// A record link (…/?record=<id>) opened before logging in survives the login redirect here.
const LINK_KEY = "uma.recordLink";
const linkFromUrl = new URLSearchParams(window.location.search).get("record");
if (linkFromUrl) {
  sessionStorage.setItem(LINK_KEY, linkFromUrl);
  window.history.replaceState({}, document.title, "/");
}

/** Owner view of one of my records: who has access, who is asking. */
interface Sharing {
  record: RecordSummary;
  granted: UserPermission[];
  requests: UserPermission[];
}


export function App() {
  const auth = useAuth();
  const token = auth.user?.access_token;
  const email = auth.user?.profile.email;

  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [sharing, setSharing] = useState<Sharing[]>([]);
  // A record opened from a link that I can't read yet: what the 401 told me about it.
  const [linked, setLinked] = useState<RecordRef | null>(null);
  const [rpt, setRpt] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [open, setOpen] = useState<RecordDetail | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "denied" | "error"; text: string } | null>(null);

  const mine = records.filter((r) => r.mine);
  const others = records.filter((r) => !r.mine);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const all = await listRecords(token);
      setRecords(all);
      // Owner side: Account REST API with my own token.
      const own = all.filter((r) => r.mine);
      setSharing(
        await Promise.all(
          own.map(async (record) => ({
            record,
            // A record whose Keycloak resource was deleted shows as "not shared" instead of failing the page.
            granted: await account.permissions(token, record.resourceId).catch(() => []),
            requests: await account.requests(token, record.resourceId).catch(() => []),
          })),
        ),
      );
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message });
    }
  }, [token]);

  useEffect(() => {
    setRpt(null);
    setLog([]);
    setOpen(null);
    setMessage(null);
    setLinked(null);
    void refresh();
  }, [token, refresh]);

  const uma = useMemo(
    () => (token ? new UmaClient(token, rpt, setRpt, (entry) => setLog((l) => [...l, entry])) : null),
    [token, rpt],
  );

  // Open a ?record= link once logged in.
  useEffect(() => {
    const pending = sessionStorage.getItem(LINK_KEY);
    if (!uma || !pending) return;
    sessionStorage.removeItem(LINK_KEY);
    void openRecord({ id: pending });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uma]);

  function denied(scope: Scope, ref: RecordRef, fromApi?: RecordRef) {
    const record = { ...ref, ...fromApi };
    setLinked(record);
    setMessage({ kind: "denied", text: `No ${scope} access to "${record.title ?? record.id}" yet. Request it from ${record.owner ?? "the owner"}.` });
  }

  function failed(status: number, body: unknown) {
    setMessage({ kind: "error", text: status === 404 ? "No such record: check the link." : `${status}: ${JSON.stringify(body)}` });
  }

  async function openRecord(ref: RecordRef) {
    if (!uma) return;
    setLog([]);
    setMessage(null);
    const result = await uma.call<RecordDetail>("GET", recordPath(ref.id));
    if (result.kind === "ok") {
      setOpen(result.body);
      setLinked(null);
      await refresh(); // a newly granted record now shows under "Shared with me"
    } else if (result.kind === "denied") {
      setOpen(null);
      denied("read", ref, result.record);
    } else failed(result.status, result.body);
  }

  async function addNote(ref: RecordRef, text: string) {
    if (!uma) return;
    setLog([]);
    setMessage(null);
    const result = await uma.call("POST", notesPath(ref.id), { text });
    if (result.kind === "ok") {
      setMessage({ kind: "ok", text: `Note added to "${ref.title ?? ref.id}".` });
      if (open?.id === ref.id) await openRecord(ref);
    } else if (result.kind === "denied") denied("write", ref, result.record);
    else failed(result.status, result.body);
  }

  async function requestAccess(record: RecordRef, scope: Scope) {
    if (!uma) return;
    setLog([]);
    const error = scope === "read" ? await uma.requestAccess("GET", recordPath(record.id)) : await uma.requestAccess("POST", notesPath(record.id), { text: "" });
    if (error === "request_submitted") setLinked(null);
    setMessage(
      error === "request_submitted"
        ? { kind: "ok", text: `Requested ${scope} on "${record.title ?? record.id}". ${record.owner ?? "The owner"} will see it in their inbox.` }
        : { kind: "error", text: `Request failed: ${error}` },
    );
    await refresh();
  }

  async function setScopes(record: RecordSummary, username: string, scopes: string[], done: string) {
    if (!token) return;
    try {
      await account.setScopes(token, record.resourceId, username, scopes);
      setMessage({ kind: "ok", text: done });
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message });
    }
    await refresh();
  }

  if (auth.isLoading) return <p className="page">Loading…</p>;

  return (
    <>
      <header className="bar">
        <div className="brand">
          <strong>Health records</strong> <span>User-Managed Access · realm uma · resource server uma-api</span>
        </div>
        {auth.isAuthenticated ? (
          <div className="who">
            <span data-testid="user-email">{email}</span>
            <a className="link" href={ACCOUNT_CONSOLE} data-testid="account-console">
              Account Console → Resources
            </a>
            <button className="ghost" onClick={() => void auth.signoutRedirect({ id_token_hint: auth.user?.id_token })}>
              Log out
            </button>
          </div>
        ) : (
          <div className="who">
            <button className="ghost" onClick={() => void auth.signinRedirect({ prompt: "create" })} data-testid="register">
              Register
            </button>
            <button className="primary" onClick={() => void auth.signinRedirect()}>
              Log in
            </button>
          </div>
        )}
      </header>

      <main className="page">
        {auth.error && <p className="error">Error: {auth.error.message}</p>}
        {!auth.isAuthenticated || !token ? (
          <LoggedOut />
        ) : (
          <>
            {message && (
              <p className={`banner ${message.kind}`} data-testid="message">
                {message.text}
              </p>
            )}
            <div className="columns">
              <div>
                <MyRecords records={mine} onOpen={openRecord} onCopied={(r) => setMessage({ kind: "ok", text: `Link to "${r.title}" copied: ${recordLink(r.id)}. Send it to whoever should be able to ask for it.` })} onCreate={async (title, entries) => {
                  try {
                    const created = await createRecord(token, title, entries);
                    setMessage({ kind: "ok", text: `Created "${created.title}" and registered it in Keycloak as resource ${created.resourceId}.` });
                  } catch (e) {
                    setMessage({ kind: "error", text: (e as Error).message });
                  }
                  await refresh();
                }} />
                <Inbox sharing={sharing} onSetScopes={setScopes} />
              </div>
              <div>
                <OthersRecords records={others} linked={linked} onOpen={openRecord} onNote={addNote} onRequest={requestAccess} />
                {open && <RecordView record={open} onClose={() => setOpen(null)} onNote={(text) => void addNote(open, text)} />}
                <RptPanel rpt={rpt} records={records} onDiscard={() => setRpt(null)} />
                <ProtocolLog log={log} />
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}

function LoggedOut() {
  return (
    <section className="card">
      <h2>Log in as one of the test users, or register a new one</h2>
      <p className="hint">
        Password <code>password</code>. Each user owns health records and decides who else may see them. Keycloak stores the
        records as <em>resources owned by the user</em>.
      </p>
      <table className="users">
        <thead>
          <tr>
            <th>User</th>
            <th>Who</th>
            <th>Owns</th>
          </tr>
        </thead>
        <tbody>
          {TEST_USERS.map((u) => (
            <tr key={u.email}>
              <td>
                <code>{u.email}</code>
              </td>
              <td>{u.who}</td>
              <td>{u.owns}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint" style={{ marginTop: "0.75rem" }}>
        New patient? <strong>Register</strong> creates an account in realm <code>uma</code> (self-registration is on); then
        create your first record.
      </p>
    </section>
  );
}

function MyRecords(props: {
  records: RecordSummary[];
  onOpen: (r: RecordSummary) => void;
  onCopied: (r: RecordSummary) => void;
  onCreate: (title: string, entries: string[]) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [entries, setEntries] = useState("");
  return (
    <section className="card" data-testid="my-records">
      <h2>My records</h2>
      <p className="hint">
        I own these. I always have access (the API checks ownership), and I decide who else does. Nobody else can see them in a
        list: to let someone ask for one, send them its link.
      </p>
      {props.records.length === 0 ? (
        <p className="hint">No records yet.</p>
      ) : (
        <ul className="records">
          {props.records.map((r) => (
            <li key={r.id}>
              <span>{r.title}</span>
              <span>
                <button
                  className="small"
                  data-testid={`copy-link-${r.id}`}
                  onClick={() => void navigator.clipboard.writeText(recordLink(r.id)).catch(() => {}).finally(() => props.onCopied(r))}
                >
                  Copy link
                </button>{" "}
                <button className="small" onClick={() => props.onOpen(r)}>
                  Open
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="new-record"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void props.onCreate(title.trim(), entries.split("\n").map((s) => s.trim()).filter(Boolean)).then(() => {
            setTitle("");
            setEntries("");
          });
        }}
      >
        <h3>New record</h3>
        <input placeholder="Title, e.g. My first health record" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="new-title" />
        <textarea placeholder="One entry per line" rows={3} value={entries} onChange={(e) => setEntries(e.target.value)} data-testid="new-entries" />
        <button className="primary" type="submit" data-testid="create">
          Create and register in Keycloak
        </button>
      </form>
    </section>
  );
}

function Inbox(props: { sharing: Sharing[]; onSetScopes: (r: RecordSummary, username: string, scopes: string[], done: string) => Promise<void> }) {
  const [shareRecord, setShareRecord] = useState("");
  const [shareUser, setShareUser] = useState("");
  const [shareScopes, setShareScopes] = useState<Scope[]>(["read"]);
  const requests = props.sharing.flatMap((s) => s.requests.map((p) => ({ ...s, p })));
  const granted = props.sharing.flatMap((s) => s.granted.map((p) => ({ ...s, p })));

  return (
    <section className="card" data-testid="inbox">
      <h2>Access requests</h2>
      <p className="hint">
        Account REST API with <em>my</em> token: <code>…/account/resources/&#123;id&#125;/permissions/requests</code>. Same data
        as Account Console → Resources.
      </p>
      {requests.length === 0 ? (
        <p className="hint">No pending requests.</p>
      ) : (
        <table>
          <tbody>
            {requests.map(({ record, granted: g, p }) => {
              const current = g.find((x) => x.username === p.username)?.scopes ?? [];
              return (
                <tr key={record.id + p.username} data-testid={`request-${record.id}`}>
                  <td>
                    <strong>{p.username}</strong> wants <code>{p.scopes.join(", ")}</code> on <em>{record.title}</em>
                  </td>
                  <td className="actions">
                    <button className="small ok" onClick={() => void props.onSetScopes(record, p.username, [...new Set([...current, ...p.scopes])], `Approved ${p.username}: ${p.scopes.join(", ")} on "${record.title}".`)}>
                      Approve
                    </button>
                    <button className="small deny" onClick={() => void props.onSetScopes(record, p.username, current, `Denied ${p.username}'s request on "${record.title}".`)}>
                      Deny
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h3>Shared</h3>
      {granted.length === 0 ? (
        <p className="hint">Not shared with anyone.</p>
      ) : (
        <table>
          <tbody>
            {granted.map(({ record, p }) => (
              <tr key={record.id + p.username} data-testid={`granted-${record.id}`}>
                <td>
                  <em>{record.title}</em> → <strong>{p.username}</strong> <code>{p.scopes.join(", ")}</code>
                </td>
                <td className="actions">
                  <button className="small deny" onClick={() => void props.onSetScopes(record, p.username, [], `Revoked ${p.username}'s access to "${record.title}".`)}>
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <form
        className="share"
        onSubmit={(e) => {
          e.preventDefault();
          const s = props.sharing.find((x) => x.record.id === shareRecord);
          if (!s || !shareUser.trim()) return;
          const current = s.granted.find((x) => x.username === shareUser.trim())?.scopes ?? [];
          void props.onSetScopes(s.record, shareUser.trim(), [...new Set([...current, ...shareScopes])], `Shared "${s.record.title}" with ${shareUser.trim()} (${shareScopes.join(", ")}).`).then(() => setShareUser(""));
        }}
      >
        <h3>Share without a request</h3>
        <select value={shareRecord} onChange={(e) => setShareRecord(e.target.value)} data-testid="share-record">
          <option value="">Record…</option>
          {props.sharing.map((s) => (
            <option key={s.record.id} value={s.record.id}>
              {s.record.title}
            </option>
          ))}
        </select>
        <input placeholder="username, e.g. bob@demo.com" value={shareUser} onChange={(e) => setShareUser(e.target.value)} data-testid="share-user" />
        {SCOPES.map((s) => (
          <label key={s}>
            <input
              type="checkbox"
              checked={shareScopes.includes(s)}
              onChange={(e) => setShareScopes((cur) => (e.target.checked ? [...cur, s] : cur.filter((x) => x !== s)))}
            />{" "}
            {s}
          </label>
        ))}
        <button className="primary" type="submit" data-testid="share">
          Share
        </button>
      </form>
    </section>
  );
}

function OthersRecords(props: {
  records: RecordSummary[];
  linked: RecordRef | null;
  onOpen: (r: RecordRef) => void;
  onNote: (r: RecordRef, text: string) => void;
  onRequest: (r: RecordRef, scope: Scope) => void;
}) {
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkedRow = props.linked && !props.records.some((r) => r.id === props.linked!.id) ? props.linked : null;
  const rows: (RecordRef & { granted?: string[]; pending?: string[] })[] = [...(linkedRow ? [linkedRow] : []), ...props.records];

  return (
    <section className="card" data-testid="others">
      <h2>Shared with me</h2>
      <p className="hint">
        Only records I hold a permission ticket for: granted = shared with me, not granted = my pending request. I can't list
        anyone else's records; the owner sends me a link.
      </p>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          const id = parseRecordLink(link);
          if (!id) {
            setLinkError("Paste a record link, e.g. http://localhost:3005/?record=3f9c1a7e");
            return;
          }
          setLinkError(null);
          setLink("");
          props.onOpen({ id });
        }}
      >
        <input placeholder="Paste a record link from its owner" value={link} onChange={(e) => setLink(e.target.value)} data-testid="record-link" />
        <button className="small" type="submit" data-testid="open-link">
          Open link
        </button>
      </form>
      {linkError && <p className="error">{linkError}</p>}
      {rows.length === 0 ? (
        <p className="hint" style={{ marginTop: "0.75rem" }}>
          Nothing shared with me yet.
        </p>
      ) : (
        <table style={{ marginTop: "0.75rem" }}>
          <tbody>
            {rows.map((r) => {
              const granted = r.granted ?? [];
              const pending = r.pending ?? [];
              return (
                <tr key={r.id} data-testid={`other-${r.id}`}>
                  <td>
                    <strong>{r.title ?? r.id}</strong>
                    <div className="hint">owner {r.owner ?? "?"}</div>
                  </td>
                  <td className="status">
                    {SCOPES.map((s) => {
                      const state = granted.includes(s) ? "granted" : pending.includes(s) ? "requested" : "locked";
                      return (
                        <span key={s} className={`chip ${state}`} data-testid={`status-${r.id}-${s}`}>
                          {s}: {state}
                        </span>
                      );
                    })}
                  </td>
                  <td className="actions">
                    <button className="small" onClick={() => props.onOpen(r)}>
                      Open
                    </button>
                    <button className="small" onClick={() => props.onNote(r, `Reviewed on ${new Date().toLocaleDateString()}`)}>
                      Add note
                    </button>
                    {SCOPES.filter((s) => !granted.includes(s) && !pending.includes(s)).map((s) => (
                      <button key={s} className="small" onClick={() => props.onRequest(r, s)} data-testid={`request-${r.id}-${s}`}>
                        Request {s}
                      </button>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function RecordView(props: { record: RecordDetail; onClose: () => void; onNote: (text: string) => void }) {
  const [text, setText] = useState("");
  const r = props.record;
  return (
    <section className="card record" data-testid="record">
      <div className="card-head">
        <div>
          <h2>{r.title}</h2>
          <p className="hint">
            owner {r.owner} · access via <code>{r.access === "owner" ? "ownership" : "RPT permission"}</code>
          </p>
        </div>
        <button className="small" onClick={props.onClose}>
          Close
        </button>
      </div>
      {!r.contentAvailable && <p className="hint">Content was kept in memory and lost when uma-server restarted; the Keycloak resource remains.</p>}
      <ul>
        {r.entries.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      {r.notes.length > 0 && (
        <>
          <h3>Notes</h3>
          <ul>
            {r.notes.map((n) => (
              <li key={n.at}>
                {n.text} <span className="hint">({n.by})</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          props.onNote(text);
          setText("");
        }}
      >
        <input placeholder="Add a note (needs write)" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="small" type="submit">
          Add
        </button>
      </form>
    </section>
  );
}

function RptPanel(props: { rpt: string | null; records: RecordSummary[]; onDiscard: () => void }) {
  const c = props.rpt ? claims(props.rpt) : null;
  const permissions = (c?.authorization as { permissions?: { rsid: string; rsname?: string; scopes?: string[] }[] } | undefined)?.permissions ?? [];
  const title = (rsid: string) => props.records.find((r) => r.resourceId === rsid)?.title ?? rsid;
  return (
    <section className="card" data-testid="rpt">
      <div className="card-head">
        <div>
          <h2>Requesting Party Token (RPT)</h2>
          <p className="hint">Issued by Keycloak for granted tickets. Its permissions are fixed until it expires.</p>
        </div>
        {props.rpt && (
          <button className="small" onClick={props.onDiscard} data-testid="discard-rpt">
            Discard RPT
          </button>
        )}
      </div>
      {!props.rpt ? (
        <p className="hint">None yet: the client holds only the login access token.</p>
      ) : (
        <>
          <div className="chips">
            {permissions.map((p) => (
              <span key={p.rsid} className="chip granted">
                {p.rsname ?? title(p.rsid)}: {(p.scopes ?? []).join(", ")}
              </span>
            ))}
          </div>
          <p className="hint" style={{ marginTop: "0.5rem" }}>
            expires {new Date(Number(c?.exp) * 1000).toLocaleTimeString()}
          </p>
        </>
      )}
    </section>
  );
}

function ProtocolLog(props: { log: LogEntry[] }) {
  return (
    <section className="card" data-testid="log">
      <h2>UMA protocol steps (last action)</h2>
      {props.log.length === 0 ? (
        <p className="hint">Open or annotate a record to see the hops.</p>
      ) : (
        <ol className="log">
          {props.log.map((e, i) => (
            <li key={i}>
              <span className="actor">{e.actor}</span> <code>{e.request}</code>
              <span className={`badge ${e.status < 300 ? "ok" : e.status === 401 ? "unauth" : "denied"}`}>{e.outcome}</span>
              {e.detail && <div className="hint mono">{e.detail}</div>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
