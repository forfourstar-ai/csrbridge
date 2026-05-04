import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../lib/api";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Badge } from "../components/ui/badge";
import NgoBrand from "../components/NgoBrand";
import StarRating from "../components/StarRating";
import { SdgChipRow, loadSdgGoals } from "../components/SdgChip";
import { Search, MapPin, BadgeCheck, Clock } from "lucide-react";

const CATEGORIES = ["Education", "Healthcare", "Environment", "Livelihood", "Gender Equality", "Sanitation"];

function formatINR(n) {
  if (!n) return "₹0";
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

export default function Marketplace() {
  const nav = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("all");
  const [location, setLocation] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sdgFilter, setSdgFilter] = useState("all");
  const [sdgList, setSdgList] = useState([]);

  useEffect(() => { loadSdgGoals().then(setSdgList); }, []);

  const load = async () => {
    setLoading(true);
    const params = {};
    if (category !== "all") params.category = category;
    if (location) params.location = location;
    if (verifiedOnly) params.verified_only = true;
    if (sdgFilter !== "all") params.sdg = sdgFilter;
    const { data } = await api.get("/projects", { params });
    setProjects(data);
    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [category, verifiedOnly, sdgFilter]);

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-12">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">CSR Project Marketplace</div>
          <h1 className="mt-2 text-4xl lg:text-5xl font-heading font-bold text-[#1A231E] tracking-tight">Find projects worth funding.</h1>
          <p className="mt-3 text-[#4A5550] max-w-2xl">Filter by category, location and verification status. Every verified project has been reviewed by a certified CA.</p>
        </div>
      </div>

      {/* Filter bar */}
      <div className="mt-8 bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-wrap items-center gap-3" data-testid="marketplace-filters">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#718096]" />
          <Input
            placeholder="Search by location (e.g. Maharashtra)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            className="pl-9"
            data-testid="marketplace-location-input"
          />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-[200px]" data-testid="marketplace-category-select"><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={sdgFilter} onValueChange={setSdgFilter}>
          <SelectTrigger className="w-[240px]" data-testid="marketplace-sdg-select"><SelectValue placeholder="UN SDG" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All SDGs</SelectItem>
            {sdgList.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: g.color }} />
                  <span>SDG {g.number} · {g.title}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm text-[#4A5550] cursor-pointer" data-testid="marketplace-verified-only-label">
          <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} className="rounded" data-testid="marketplace-verified-only-checkbox" />
          Verified only
        </label>
        <Button onClick={load} className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white" data-testid="marketplace-search-btn">Search</Button>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="mt-12 text-center text-[#718096]">Loading projects…</div>
      ) : projects.length === 0 ? (
        <div className="mt-16 text-center text-[#718096]">No projects match your filters yet.</div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="marketplace-grid">
          {projects.map((p) => (
            <article
              key={p.id}
              data-testid={`project-card-${p.id}`}
              onClick={(e) => {
                // don't navigate if user clicked an inner link (e.g. NGO brand)
                if (e.target.closest("a")) return;
                nav(`/projects/${p.id}`);
              }}
              className="group bg-white border border-[#E2E8F0] rounded-lg overflow-hidden card-hover cursor-pointer"
            >
              <div className="aspect-[16/10] overflow-hidden bg-[#F9F9F7]">
                {p.image_url && <img src={p.image_url} alt={p.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />}
              </div>
              <div className="p-5">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className="bg-[#F9F9F7] text-[#2B4C3B] hover:bg-[#F9F9F7] border border-[#E2E8F0]">{p.category}</Badge>
                  {p.ngo_verification_status === "verified" && (
                    <Badge className="bg-[#E8F3EE] text-[#1F7A54] hover:bg-[#E8F3EE] border border-[#1F7A54]/20"><BadgeCheck className="w-3 h-3 mr-1" />Verified NGO</Badge>
                  )}
                  {p.ngo_star_rating > 0 && (
                    <span className="ml-auto" title={`Impact rating: ${p.ngo_star_rating}/4`}>
                      <StarRating rating={p.ngo_star_rating} size="sm" />
                    </span>
                  )}
                </div>
                <h3 className="mt-3 font-heading font-semibold text-[#1A231E] text-lg leading-snug line-clamp-2">{p.title}</h3>
                {p.sdg_goals && p.sdg_goals.length > 0 && (
                  <div className="mt-2"><SdgChipRow goalIds={p.sdg_goals} size="sm" showTitle={false} max={4} /></div>
                )}
                <div className="mt-2 flex items-center gap-3 text-xs text-[#718096]">
                  <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{p.location}</span>
                  <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{p.timeline_months} mo</span>
                </div>
                <div className="mt-4 pt-4 border-t border-[#E2E8F0] flex items-end justify-between gap-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">Funding need</div>
                    <div className="text-xl font-heading font-bold text-[#2B4C3B]">{formatINR(p.funding_required)}</div>
                  </div>
                  <div className="min-w-0 max-w-[55%]">
                    <NgoBrand name={p.ngo_name} website={p.ngo_website} logoUrl={p.ngo_logo_url} size="sm" testId={`ngo-brand-${p.ngo_user_id}`} />
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
