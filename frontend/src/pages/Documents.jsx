import React, { useEffect, useRef, useState } from "react";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { Upload, FileText, Trash2, Download } from "lucide-react";

const CATEGORIES = ["Registration Certificate", "CSR Eligibility (80G/12A)", "Bank Proof", "Impact Report", "Agreement", "Other"];

export default function Documents() {
  const { user } = useAuth();
  const [files, setFiles] = useState([]);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef(null);

  const load = async () => {
    try {
      const { data } = await api.get("/files/mine");
      setFiles(data);
    } catch { /* ignore */ }
  };
  useEffect(() => { load(); }, []);

  const doUpload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    form.append("category", category);
    setBusy(true);
    try {
      await api.post("/files/upload", form, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("File uploaded");
      load();
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
    finally { setBusy(false); if (fileInput.current) fileInput.current.value = ""; }
  };

  const download = async (fileId, filename) => {
    try {
      const res = await api.get(`/files/${fileId}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { toast.error("Download failed"); }
  };

  const remove = async (id) => {
    try { await api.delete(`/files/${id}`); toast.success("Deleted"); load(); }
    catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-8 py-10">
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Document Vault</div>
        <h1 className="mt-2 text-4xl font-heading font-bold text-[#1A231E] tracking-tight">Your files</h1>
        <p className="mt-1 text-[#4A5550] text-sm">{user.role === "ngo" ? "Upload registration certs, 80G/12A proof, bank details and impact reports for CA verification." : user.role === "ca" ? "Upload audit notes and compliance templates." : "Upload agreements and CSR reports."}</p>
      </div>

      <div className="mt-8 bg-white border border-[#E2E8F0] rounded-lg p-6" data-testid="upload-panel">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-[200px]">
            <div className="text-xs font-semibold text-[#8FB9A8] uppercase tracking-wider mb-1.5">Category</div>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger data-testid="upload-category-select"><SelectValue /></SelectTrigger>
              <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <input ref={fileInput} type="file" onChange={doUpload} className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xlsx,.csv,.txt" data-testid="upload-file-input" />
          <Button onClick={() => fileInput.current?.click()} disabled={busy} className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-10" data-testid="upload-trigger-btn">
            <Upload className="w-4 h-4 mr-1.5" /> {busy ? "Uploading…" : "Upload file"}
          </Button>
        </div>
        <p className="mt-3 text-xs text-[#718096]">Max 15 MB. PDF, images, Word, Excel, CSV, TXT.</p>
      </div>

      <div className="mt-8">
        <h2 className="font-heading font-semibold text-[#1A231E] text-lg">Uploaded files</h2>
        {files.length === 0 ? (
          <div className="mt-3 bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-sm text-[#718096]">No files yet.</div>
        ) : (
          <div className="mt-4 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <table className="w-full text-sm" data-testid="files-table">
              <thead className="bg-[#F9F9F7] text-left text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">
                <tr><th className="px-4 py-3">File</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Size</th><th className="px-4 py-3"></th></tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id} className="border-t border-[#E2E8F0]" data-testid={`file-row-${f.id}`}>
                    <td className="px-4 py-3 flex items-center gap-2"><FileText className="w-4 h-4 text-[#2B4C3B]" /> <span className="font-medium text-[#1A231E]">{f.original_filename}</span></td>
                    <td className="px-4 py-3 text-[#4A5550]">{f.category}</td>
                    <td className="px-4 py-3 text-[#4A5550]">{(f.size / 1024).toFixed(1)} KB</td>
                    <td className="px-4 py-3 text-right space-x-1">
                      <Button size="sm" variant="ghost" onClick={() => download(f.id, f.original_filename)} data-testid={`file-download-${f.id}`}><Download className="w-4 h-4" /></Button>
                      <Button size="sm" variant="ghost" onClick={() => remove(f.id)} data-testid={`file-delete-${f.id}`}><Trash2 className="w-4 h-4 text-[#DC2626]" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
