import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import { Building2, HeartHandshake, ShieldCheck } from "lucide-react";

const roles = [
  { id: "company", label: "Company", icon: Building2, desc: "Fund verified CSR projects & track compliance." },
  { id: "ngo", label: "NGO", icon: HeartHandshake, desc: "List projects and attract corporate partners." },
  { id: "ca", label: "Chartered Accountant", icon: ShieldCheck, desc: "Verify NGOs and audit CSR fund flows." },
];

export default function Register() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { register } = useAuth();
  const initialRole = sp.get("role") && roles.find(r => r.id === sp.get("role")) ? sp.get("role") : "company";

  const [role, setRole] = useState(initialRole);
  const [form, setForm] = useState({ name: "", organization: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (form.password.length < 6) { toast.error("Password must be at least 6 characters"); return; }
    setBusy(true);
    const r = await register({ ...form, role });
    setBusy(false);
    if (r.ok) {
      toast.success("Account created");
      nav("/onboarding");
    } else {
      toast.error(r.error);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-6 py-14">
      <h1 className="text-4xl font-heading font-bold text-[#1A231E] tracking-tight">Create your account</h1>
      <p className="text-[#4A5550] mt-2 text-sm">Choose your role to get started.</p>

      <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3" data-testid="role-selector">
        {roles.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRole(r.id)}
            data-testid={`register-role-${r.id}-btn`}
            className={`text-left p-4 rounded-lg border-2 transition-all ${role === r.id ? "border-[#2B4C3B] bg-white" : "border-[#E2E8F0] bg-white hover:border-[#8FB9A8]"}`}
          >
            <r.icon className={`w-5 h-5 ${role === r.id ? "text-[#2B4C3B]" : "text-[#718096]"}`} />
            <div className="mt-2 font-semibold text-[#1A231E]">{r.label}</div>
            <div className="text-xs text-[#4A5550] mt-1 leading-relaxed">{r.desc}</div>
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-8 space-y-5" data-testid="register-form">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <Label htmlFor="name">Full Name</Label>
            <Input id="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1.5" data-testid="register-name-input" />
          </div>
          <div>
            <Label htmlFor="org">{role === "company" ? "Company" : role === "ngo" ? "NGO name" : "Firm name"}</Label>
            <Input id="org" required value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} className="mt-1.5" data-testid="register-org-input" />
          </div>
        </div>
        <div>
          <Label htmlFor="email">Work Email</Label>
          <Input id="email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1.5" data-testid="register-email-input" />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="mt-1.5" data-testid="register-password-input" />
        </div>
        <Button type="submit" disabled={busy} data-testid="register-submit-btn" className="w-full bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-11">
          {busy ? "Creating..." : `Create ${roles.find(r => r.id === role).label} account`}
        </Button>
      </form>

      <p className="text-sm text-[#4A5550] mt-6 text-center">
        Already have an account? <Link to="/login" className="text-[#2B4C3B] font-semibold hover:underline">Sign in</Link>
      </p>
    </div>
  );
}
