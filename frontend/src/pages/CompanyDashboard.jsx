import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { Sparkles, TrendingUp, HeartHandshake, Download, ArrowUpRight } from "lucide-react";

function formatINR(n) {
  if (!n) return "₹0";
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

const INDUSTRIES = ["IT Services", "Manufacturing", "Banking & Finance", "Pharma & Healthcare", "FMCG", "Energy", "Telecom", "Other"];
const FOCUS = ["Education", "Healthcare", "Environment", "Livelihood", "Gender Equality", "Sanitation"];

export default function CompanyDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({ interests_count: 0, active_projects: 0, total_pledged: 0, recent_interests: [] });
  const [matchForm, setMatchForm] = useState({ budget: "10000000", industry: "IT Services", focus_areas: [] });
  const [recs, setRecs] = useState(null);
  const [matching, setMatching] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get("/stats/company");
      setStats(data);
    } catch (e) { /* noop */ }
  };
  useEffect(() => { load(); }, []);

  const toggleFocus = (f) => {
    setMatchForm((m) => ({ ...m, focus_areas: m.focus_areas.includes(f) ? m.focus_areas.filter(x => x !== f) : [...m.focus_areas, f] }));
  };

  const runMatch = async () => {
    setMatching(true);
    try {
      const { data } = await api.post("/ai/match", {
        budget: parseFloat(matchForm.budget) || 0,
        industry: matchForm.industry,
        focus_areas: matchForm.focus_areas,
      });
      setRecs(data);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail));
    } finally {
      setMatching(false);
    }
  };

  const exportCsv = () => {
    const rows = [["Project", "NGO", "Pledge (INR)", "Status", "Date"], ...stats.recent_interests.map(i => [
      i.project_title, i.ngo_name, i.pledge_amount || 0, i.status, i.created_at,
    ])];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "csr-report.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Company Dashboard</div>
          <h1 className="mt-2 text-4xl font-heading font-bold text-[#1A231E] tracking-tight">Hi {user.name.split(" ")[0]}</h1>
          <p className="mt-1 text-[#4A5550] text-sm">{user.organization} · CSR Section 135</p>
        </div>
        <Button onClick={exportCsv} variant="outline" data-testid="export-csr-btn" className="border-[#2B4C3B] text-[#2B4C3B]">
          <Download className="w-4 h-4 mr-1.5" /> Export CSR Report
        </Button>
      </div>

      {/* Stat tiles */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { l: "Active interests", v: stats.interests_count, icon: HeartHandshake },
          { l: "Active projects", v: stats.active_projects, icon: TrendingUp },
          { l: "Total pledged", v: formatINR(stats.total_pledged), icon: ArrowUpRight },
        ].map((s, i) => (
          <div key={i} className="bg-white border border-[#E2E8F0] rounded-lg p-5 card-hover" data-testid={`company-stat-${i}`}>
            <div className="flex items-center justify-between">
              <div className="text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">{s.l}</div>
              <s.icon className="w-4 h-4 text-[#8FB9A8]" />
            </div>
            <div className="mt-2 text-3xl font-heading font-bold text-[#1A231E]">{s.v}</div>
          </div>
        ))}
      </div>

      {/* AI Matching */}
      <section className="mt-10 bg-white border border-[#E2E8F0] rounded-lg p-6" data-testid="ai-match-panel">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#D97757]" />
          <h2 className="font-heading font-semibold text-[#1A231E] text-lg">AI Budget Matcher</h2>
          <Badge className="bg-[#E8F3EE] text-[#1F7A54] border border-[#1F7A54]/20 text-[10px]">Claude Sonnet 4.5</Badge>
        </div>
        <p className="text-sm text-[#4A5550] mt-1">Tell us your CSR budget & focus, we'll match verified NGO projects.</p>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <Label>CSR Budget (₹)</Label>
            <Input type="number" value={matchForm.budget} onChange={(e) => setMatchForm({ ...matchForm, budget: e.target.value })} className="mt-1.5" data-testid="ai-match-budget-input" />
          </div>
          <div>
            <Label>Industry</Label>
            <Select value={matchForm.industry} onValueChange={(v) => setMatchForm({ ...matchForm, industry: v })}>
              <SelectTrigger className="mt-1.5" data-testid="ai-match-industry-select"><SelectValue /></SelectTrigger>
              <SelectContent>{INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button disabled={matching} onClick={runMatch} className="w-full bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-10" data-testid="ai-match-run-btn">
              {matching ? "Matching…" : "Run AI Match"}
            </Button>
          </div>
        </div>

        <div className="mt-4">
          <Label>Focus Areas</Label>
          <div className="flex flex-wrap gap-2 mt-2">
            {FOCUS.map((f) => (
              <button key={f} onClick={() => toggleFocus(f)} data-testid={`ai-match-focus-${f.toLowerCase().replace(" ", "-")}`}
                className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${matchForm.focus_areas.includes(f) ? "bg-[#2B4C3B] text-white border-[#2B4C3B]" : "bg-white text-[#4A5550] border-[#E2E8F0] hover:border-[#2B4C3B]"}`}>
                {f}
              </button>
            ))}
          </div>
        </div>

        {recs && (
          <div className="mt-6 pt-6 border-t border-[#E2E8F0]" data-testid="ai-match-results">
            <div className="text-sm text-[#4A5550] italic">“{recs.rationale}”</div>
            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              {recs.recommendations.map((r) => (
                <Link key={r.id} to={`/projects/${r.id}`} data-testid={`ai-match-rec-${r.id}`} className="bg-[#F9F9F7] border border-[#E2E8F0] rounded-lg p-4 card-hover">
                  <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">{r.category}</div>
                  <div className="mt-1 font-heading font-semibold text-[#1A231E] leading-snug line-clamp-2">{r.title}</div>
                  <div className="mt-2 text-xs text-[#4A5550]">{r.location} · {r.timeline_months} mo</div>
                  <div className="mt-3 text-[#2B4C3B] font-semibold">{formatINR(r.funding_required)}</div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Interests */}
      <section className="mt-10">
        <h2 className="font-heading font-semibold text-[#1A231E] text-xl">My CSR Activities</h2>
        <div className="mt-4 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          {stats.recent_interests.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#718096]">No activities yet. <Link to="/marketplace" className="text-[#2B4C3B] font-semibold">Explore projects →</Link></div>
          ) : (
            <table className="w-full text-sm" data-testid="interests-table">
              <thead className="bg-[#F9F9F7] text-left text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">
                <tr><th className="px-4 py-3">Project</th><th className="px-4 py-3">NGO</th><th className="px-4 py-3">Pledge</th><th className="px-4 py-3">Status</th></tr>
              </thead>
              <tbody>
                {stats.recent_interests.map((i) => (
                  <tr key={i.id} className="border-t border-[#E2E8F0]">
                    <td className="px-4 py-3 font-medium text-[#1A231E]">{i.project_title}</td>
                    <td className="px-4 py-3 text-[#4A5550]">{i.ngo_name}</td>
                    <td className="px-4 py-3">{formatINR(i.pledge_amount || 0)}</td>
                    <td className="px-4 py-3"><Badge className="bg-[#FEF3C7] text-[#92400E] border-0">{i.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
