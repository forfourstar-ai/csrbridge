import React, { useEffect, useState } from "react";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Badge } from "../components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "../components/ui/dialog";
import NgoBrand from "../components/NgoBrand";
import StarRating from "../components/StarRating";
import SdgFocusEditor from "../components/SdgFocusEditor";
import { SdgChipRow } from "../components/SdgChip";
import { toast } from "sonner";
import { BadgeCheck, Clock, XCircle, Plus } from "lucide-react";

const CATEGORIES = ["Education", "Healthcare", "Environment", "Livelihood", "Gender Equality", "Sanitation"];

function formatINR(n) {
  if (!n) return "₹0";
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

const VStatus = ({ status }) => {
  if (status === "verified") return <Badge className="bg-[#E8F3EE] text-[#1F7A54] border border-[#1F7A54]/20"><BadgeCheck className="w-3 h-3 mr-1" />Verified</Badge>;
  if (status === "rejected") return <Badge className="bg-[#FEE2E2] text-[#DC2626] border-0"><XCircle className="w-3 h-3 mr-1" />Rejected</Badge>;
  return <Badge className="bg-[#FEF3C7] text-[#92400E] border-0"><Clock className="w-3 h-3 mr-1" />Pending CA Review</Badge>;
};

export default function NgoDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({ projects_count: 0, interests_count: 0, total_pledged: 0, verification_status: "pending" });
  const [profile, setProfile] = useState({ org_name: "", registration_number: "", about: "", website: "", logo_url: "", address: "", bank_account_name: "", bank_account_number: "", bank_ifsc: "", csr_eligibility_proof: "", past_work: "" });
  const [projects, setProjects] = useState([]);
  const [interests, setInterests] = useState([]);
  const [open, setOpen] = useState(false);
  const [newProject, setNewProject] = useState({ title: "", description: "", category: "Education", location: "", funding_required: "", timeline_months: "12", impact_metric: "", image_url: "", sdg_goals: [] });
  const [allSdgs, setAllSdgs] = useState([]);

  useEffect(() => {
    api.get("/onboarding/sdg-goals").then(({ data }) => setAllSdgs(data)).catch(() => {});
  }, []);

  const toggleProjectSdg = (id) => {
    setNewProject((np) => {
      const has = np.sdg_goals.includes(id);
      const next = has ? np.sdg_goals.filter((x) => x !== id) : [...np.sdg_goals, id].slice(0, 4);
      return { ...np, sdg_goals: next };
    });
  };

  const load = async () => {
    try {
      const [s, p, pr, ints] = await Promise.all([
        api.get("/stats/ngo"),
        api.get("/ngo/my-profile"),
        api.get("/ngo/my-projects"),
        api.get("/interests/mine"),
      ]);
      setStats(s.data);
      if (p.data && Object.keys(p.data).length) setProfile((prev) => ({ ...prev, ...p.data }));
      setProjects(pr.data);
      setInterests(ints.data);
    } catch (e) { /* ignore */ }
  };
  useEffect(() => { load(); }, []);

  const saveProfile = async () => {
    try {
      await api.put("/ngo/my-profile", profile);
      toast.success("Profile saved");
      load();
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  const createProject = async () => {
    if (!newProject.title || !newProject.description || !newProject.funding_required) { toast.error("Please fill required fields"); return; }
    try {
      await api.post("/projects", {
        ...newProject,
        funding_required: parseFloat(newProject.funding_required),
        timeline_months: parseInt(newProject.timeline_months) || 12,
      });
      toast.success("Project listed!");
      setOpen(false);
      setNewProject({ title: "", description: "", category: "Education", location: "", funding_required: "", timeline_months: "12", impact_metric: "", image_url: "", sdg_goals: [] });
      load();
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">NGO Dashboard</div>
          <div className="mt-2">
            <NgoBrand name={user.organization || user.name} website={profile.website} logoUrl={profile.logo_url} size="lg" testId="ngo-header-brand" />
          </div>
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <VStatus status={stats.verification_status} />
            {profile.star_rating > 0 && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#E2E8F0] rounded-full" data-testid="ngo-header-stars">
                <StarRating rating={profile.star_rating} size="sm" />
                <span className="text-[11px] font-semibold text-[#4A5550]">Impact {profile.impact_score || profile.star_rating}.0/4</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { l: "Listed projects", v: stats.projects_count },
          { l: "Corporate interests", v: stats.interests_count },
          { l: "Total pledged", v: formatINR(stats.total_pledged) },
        ].map((s, i) => (
          <div key={i} className="bg-white border border-[#E2E8F0] rounded-lg p-5" data-testid={`ngo-stat-${i}`}>
            <div className="text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">{s.l}</div>
            <div className="mt-2 text-3xl font-heading font-bold text-[#1A231E]">{s.v}</div>
          </div>
        ))}
      </div>

      <SdgFocusEditor />


      <Tabs defaultValue="projects" className="mt-10">
        <TabsList className="bg-white border border-[#E2E8F0]">
          <TabsTrigger value="projects" data-testid="ngo-tab-projects">Projects</TabsTrigger>
          <TabsTrigger value="profile" data-testid="ngo-tab-profile">NGO Profile</TabsTrigger>
          <TabsTrigger value="interests" data-testid="ngo-tab-interests">Incoming Interests</TabsTrigger>
        </TabsList>

        <TabsContent value="projects" className="mt-4">
          <div className="flex justify-between items-center mb-4">
            <h2 className="font-heading font-semibold text-[#1A231E] text-lg">Your projects</h2>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button className="bg-[#D97757] hover:bg-[#C26649] text-white" data-testid="ngo-new-project-btn"><Plus className="w-4 h-4 mr-1" /> New Project</Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>List a new CSR project</DialogTitle>
                  <DialogDescription>Provide details about your project. Once published, verified companies can express interest.</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2"><Label>Title *</Label><Input value={newProject.title} onChange={(e) => setNewProject({ ...newProject, title: e.target.value })} data-testid="np-title-input" /></div>
                  <div className="md:col-span-2"><Label>Description *</Label><Textarea rows={4} value={newProject.description} onChange={(e) => setNewProject({ ...newProject, description: e.target.value })} data-testid="np-desc-input" /></div>
                  <div><Label>Category</Label>
                    <Select value={newProject.category} onValueChange={(v) => setNewProject({ ...newProject, category: v })}>
                      <SelectTrigger data-testid="np-category-select"><SelectValue /></SelectTrigger>
                      <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div><Label>Location</Label><Input value={newProject.location} onChange={(e) => setNewProject({ ...newProject, location: e.target.value })} data-testid="np-location-input" /></div>
                  <div><Label>Funding required (₹) *</Label><Input type="number" value={newProject.funding_required} onChange={(e) => setNewProject({ ...newProject, funding_required: e.target.value })} data-testid="np-funding-input" /></div>
                  <div><Label>Timeline (months)</Label><Input type="number" value={newProject.timeline_months} onChange={(e) => setNewProject({ ...newProject, timeline_months: e.target.value })} data-testid="np-timeline-input" /></div>
                  <div className="md:col-span-2"><Label>Impact metric</Label><Input value={newProject.impact_metric} onChange={(e) => setNewProject({ ...newProject, impact_metric: e.target.value })} placeholder="e.g. 6,000 students; 20 schools" data-testid="np-impact-input" /></div>
                  <div className="md:col-span-2"><Label>Image URL (optional)</Label><Input value={newProject.image_url} onChange={(e) => setNewProject({ ...newProject, image_url: e.target.value })} data-testid="np-image-input" /></div>
                  <div className="md:col-span-2">
                    <Label>UN SDG focus <span className="text-[#718096] font-normal text-xs">(pick up to 4 — auto-derived from category if left empty)</span></Label>
                    <div className="mt-2 grid grid-cols-6 sm:grid-cols-9 gap-1.5" data-testid="np-sdg-picker">
                      {allSdgs.map((g) => {
                        const isSel = newProject.sdg_goals.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => toggleProjectSdg(g.id)}
                            data-testid={`np-sdg-${g.id}`}
                            className={`relative aspect-square rounded overflow-hidden transition-all ${isSel ? "ring-2 ring-offset-1 ring-[#2B4C3B]" : "opacity-70 hover:opacity-100"}`}
                            style={{ backgroundColor: g.color }}
                            title={`SDG ${g.number}: ${g.title}`}
                          >
                            {g.icon_url && (
                              <img
                                src={g.icon_url}
                                alt={`SDG ${g.number}`}
                                loading="lazy"
                                className="absolute inset-0 w-full h-full object-cover"
                                onError={(e) => { e.currentTarget.style.display = "none"; }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {newProject.sdg_goals.length > 0 && (
                      <div className="text-[10px] text-[#4A5550] mt-2">
                        Selected: <span className="font-semibold">{newProject.sdg_goals.length}/4</span>
                      </div>
                    )}
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button onClick={createProject} className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white" data-testid="np-submit-btn">Create Project</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          {projects.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-sm text-[#718096]">No projects listed yet. Click "New Project" to begin.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((p) => (
                <div key={p.id} className="bg-white border border-[#E2E8F0] rounded-lg p-5 card-hover" data-testid={`ngo-project-${p.id}`}>
                  <Badge className="bg-[#F9F9F7] text-[#2B4C3B] border border-[#E2E8F0]">{p.category}</Badge>
                  <h3 className="mt-3 font-heading font-semibold text-[#1A231E] leading-snug line-clamp-2">{p.title}</h3>
                  {p.sdg_goals && p.sdg_goals.length > 0 && (
                    <div className="mt-2"><SdgChipRow goalIds={p.sdg_goals} size="sm" showTitle={false} max={4} /></div>
                  )}
                  <div className="mt-2 text-xs text-[#718096]">{p.location} · {p.timeline_months} mo</div>
                  <div className="mt-3 text-[#2B4C3B] font-semibold">{formatINR(p.funding_required)}</div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="profile" className="mt-4">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 max-w-3xl">
            <p className="text-xs text-[#718096] mb-4">Complete your profile for CA verification. Once verified, your projects get a badge and appear in AI matches for companies.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div><Label>Organisation name</Label><Input value={profile.org_name} onChange={(e) => setProfile({ ...profile, org_name: e.target.value })} data-testid="ngo-prof-name" /></div>
              <div><Label>Registration number</Label><Input value={profile.registration_number} onChange={(e) => setProfile({ ...profile, registration_number: e.target.value })} data-testid="ngo-prof-regno" /></div>
              <div className="md:col-span-2"><Label>About</Label><Textarea rows={3} value={profile.about} onChange={(e) => setProfile({ ...profile, about: e.target.value })} data-testid="ngo-prof-about" /></div>
              <div><Label>Website</Label><Input value={profile.website} onChange={(e) => setProfile({ ...profile, website: e.target.value })} data-testid="ngo-prof-web" placeholder="https://your-ngo.org" /></div>
              <div><Label>Logo URL</Label><Input value={profile.logo_url} onChange={(e) => setProfile({ ...profile, logo_url: e.target.value })} data-testid="ngo-prof-logo" placeholder="https://your-ngo.org/logo.png" /></div>
              <div><Label>Address</Label><Input value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} data-testid="ngo-prof-address" /></div>
              <div><Label>Bank account name</Label><Input value={profile.bank_account_name} onChange={(e) => setProfile({ ...profile, bank_account_name: e.target.value })} data-testid="ngo-prof-bankname" /></div>
              <div><Label>Bank account number</Label><Input value={profile.bank_account_number} onChange={(e) => setProfile({ ...profile, bank_account_number: e.target.value })} data-testid="ngo-prof-bankacc" /></div>
              <div><Label>IFSC</Label><Input value={profile.bank_ifsc} onChange={(e) => setProfile({ ...profile, bank_ifsc: e.target.value })} data-testid="ngo-prof-ifsc" /></div>
              <div className="md:col-span-2"><Label>CSR eligibility proof</Label><Textarea rows={2} value={profile.csr_eligibility_proof} onChange={(e) => setProfile({ ...profile, csr_eligibility_proof: e.target.value })} placeholder="e.g. 12A, 80G, FCRA details" data-testid="ngo-prof-eligibility" /></div>
              <div className="md:col-span-2"><Label>Past work / track record</Label><Textarea rows={3} value={profile.past_work} onChange={(e) => setProfile({ ...profile, past_work: e.target.value })} data-testid="ngo-prof-pastwork" /></div>
            </div>
            <Button onClick={saveProfile} className="mt-6 bg-[#2B4C3B] hover:bg-[#1E362A] text-white" data-testid="ngo-prof-save-btn">Save Profile</Button>
          </div>
        </TabsContent>

        <TabsContent value="interests" className="mt-4">
          {interests.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-sm text-[#718096]">No interests yet — get verified & list projects to attract companies.</div>
          ) : (
            <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-[#F9F9F7] text-left text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">
                  <tr><th className="px-4 py-3">Company</th><th className="px-4 py-3">Project</th><th className="px-4 py-3">Pledge</th><th className="px-4 py-3">Message</th></tr>
                </thead>
                <tbody>
                  {interests.map((i) => (
                    <tr key={i.id} className="border-t border-[#E2E8F0]">
                      <td className="px-4 py-3 font-medium text-[#1A231E]">{i.company_name}</td>
                      <td className="px-4 py-3 text-[#4A5550]">{i.project_title}</td>
                      <td className="px-4 py-3">{formatINR(i.pledge_amount || 0)}</td>
                      <td className="px-4 py-3 text-[#4A5550] max-w-md">{i.message || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
