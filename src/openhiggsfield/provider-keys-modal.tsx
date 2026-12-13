"use client";

import { useEffect, useState, type FormEvent } from "react";
import { deleteProviderKey, listProviderKeys, saveProviderKey, setDefaultProviderKey, testProviderKey } from "@/generation/provider-keys";
import { PROVIDERS } from "@/generation/provider-constants";
import { CloseIcon } from "./icons";

type KeyRow = Awaited<ReturnType<typeof listProviderKeys>>[number];

export function ProviderKeysModal({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [provider, setProvider] = useState("gemini");
  const [label, setLabel] = useState("My key");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [modelId, setModelId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    try { setKeys(await listProviderKeys()); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load saved keys."); }
  }
  useEffect(() => { void refresh(); }, []);

  function resetForm() {
    setEditingId(""); setProvider("gemini"); setLabel("My key"); setApiKey(""); setBaseUrl(""); setModelId("");
  }
  function edit(key: KeyRow) {
    setEditingId(key.id); setProvider(key.provider); setLabel(key.label);
    setApiKey(""); setBaseUrl(key.baseUrl); setModelId(key.modelId);
    setError(""); setMessage("Editing key details. Leave API key blank to keep the saved secret.");
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await saveProviderKey({ id: editingId || undefined, provider, label, apiKey, baseUrl, modelId });
      resetForm(); setMessage("API key saved securely."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save key."); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    if (!window.confirm("Delete this saved API key?")) return;
    setBusy(true); setError(""); setMessage("");
    try { await deleteProviderKey(id); if (editingId === id) resetForm(); setMessage("Key deleted."); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not delete key."); }
    finally { setBusy(false); }
  }
  async function test(id: string) {
    setBusy(true); setError(""); setMessage("");
    try { const result = await testProviderKey(id); setMessage(result.message); }
    catch (e) { setError(e instanceof Error ? e.message : "Key test failed."); }
    finally { setBusy(false); }
  }
  async function makeDefault(id: string) {
    setBusy(true); setError(""); setMessage("");
    try { await setDefaultProviderKey(id); setMessage("Default provider key updated."); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not set default key."); }
    finally { setBusy(false); }
  }

  return <dialog className="ohf-provider-dialog" open aria-labelledby="ohf-provider-title">
    <div className="ohf-dialog-panel ohf-keys-panel">
      <div className="ohf-keys-head">
        <div><div id="ohf-provider-title" className="ohf-keys-title">API Key Manager</div>
        <p className="ohf-keys-copy">Manage multiple provider keys. Secrets are encrypted before storage and never shown again. Generation currently supports Pollinations; other providers can be saved and tested but need their generation adapters.</p></div>
        <button type="button" className="ohf-icon-btn" aria-label="Close" onClick={onClose}><CloseIcon size={13}/></button>
      </div>
      <form className="ohf-keys-form" onSubmit={(e) => void submit(e)}>
        <label className="ohf-field"><div className="ohf-field-label">Provider</div>
          <select className="ohf-input" value={provider} onChange={e => setProvider(e.target.value)}>
            {PROVIDERS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="ohf-field"><div className="ohf-field-label">Key label</div>
          <input className="ohf-input" value={label} onChange={e => setLabel(e.target.value)} placeholder="Personal Gemini key" required/>
        </label>
        <label className="ohf-field"><div className="ohf-field-label">API key {editingId ? "(optional — blank keeps current key)" : ""}</div>
          <input className="ohf-input ohf-input--mono" type="password" autoComplete="new-password" value={apiKey} onChange={e => setApiKey(e.target.value)} required={!editingId} placeholder={editingId ? "Saved securely — enter only to replace" : "Paste provider API key"}/>
        </label>
        {provider === "custom" && <label className="ohf-field"><div className="ohf-field-label">HTTPS Base URL</div>
          <input className="ohf-input" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="https://api.example.com" required/>
        </label>}
        <label className="ohf-field"><div className="ohf-field-label">Model ID (optional)</div>
          <input className="ohf-input" value={modelId} onChange={e => setModelId(e.target.value)} placeholder="Provider model identifier"/>
          {provider === "pollinations" && <p className="ohf-keys-copy">Use both models: image=MODEL_ID;video=MODEL_ID. Example: image=openai;video=google/veo-3.1-fast. Availability and pricing depend on the selected model and your Pollinations account.</p>}
        </label>
        {error && <div className="ohf-alert" role="alert"><span className="ohf-alert-text">{error}</span></div>}
        {message && <div className="ohf-alert" role="status"><span className="ohf-alert-text">{message}</span></div>}
        <div className="ohf-keys-actions">
          {editingId && <button type="button" className="ohf-btn-quiet" onClick={resetForm} disabled={busy}>Cancel edit</button>}
          <button className="ohf-keys-save" type="submit" disabled={busy || (!editingId && !apiKey.trim())}>{busy ? "Please wait…" : editingId ? "Save changes" : "Save API key"}</button>
        </div>
      </form>
      <div className="ohf-provider-list"><div className="ohf-field-label">Saved keys ({keys.length})</div>
        {keys.length === 0 ? <p className="ohf-keys-copy">No provider keys saved yet.</p> : keys.map(k => <div className="ohf-provider-row" key={k.id}>
          <div className="ohf-provider-info"><strong>{PROVIDERS.find(p => p.id === k.provider)?.label ?? k.provider}</strong><div className="ohf-keys-copy">{k.label} · {k.maskedKey}</div>{k.isDefault && <span className="ohf-provider-default">Default</span>}</div>
          <div className="ohf-provider-actions">
            {!k.isDefault && <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => void makeDefault(k.id)}>Default</button>}
            <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => void test(k.id)}>Test</button>
            <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => edit(k)}>Edit</button>
            <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => void remove(k.id)}>Delete</button>
          </div>
        </div>)}
      </div>
    </div>
  </dialog>;
}
