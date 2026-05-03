import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";

export default function Login() {
  const nav = useNavigate();
  const loc = useLocation();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const r = await login(email, password);
    setBusy(false);
    if (r.ok) {
      toast.success(`Welcome back, ${r.user.name.split(" ")[0]}`);
      nav(loc.state?.from || "/dashboard");
    } else {
      toast.error(r.error);
    }
  };

  const quickFill = (e, p) => { setEmail(e); setPassword(p); };

  return (
    <div className="max-w-md mx-auto px-6 py-16">
      <h1 className="text-4xl font-heading font-bold text-[#1A231E] tracking-tight">Welcome back</h1>
      <p className="text-[#4A5550] mt-2 text-sm">Sign in to your CSR Bridge account.</p>

      <form onSubmit={onSubmit} className="mt-8 space-y-5" data-testid="login-form">
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5" data-testid="login-email-input" />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5" data-testid="login-password-input" />
        </div>
        <Button type="submit" disabled={busy} data-testid="login-submit-btn" className="w-full bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-11">
          {busy ? "Signing in..." : "Sign in"}
        </Button>
      </form>

      <div className="mt-8 bg-white border border-[#E2E8F0] rounded-lg p-4">
        <div className="text-xs font-semibold text-[#8FB9A8] uppercase tracking-wider mb-3">Demo accounts</div>
        <div className="space-y-2 text-sm">
          {[
            { r: "Company", e: "company@demo.in", p: "Demo@12345" },
            { r: "NGO", e: "ngo@demo.in", p: "Demo@12345" },
            { r: "CA", e: "ca@demo.in", p: "Demo@12345" },
          ].map((d) => (
            <button key={d.e} type="button" onClick={() => quickFill(d.e, d.p)} data-testid={`demo-fill-${d.r.toLowerCase()}-btn`}
              className="w-full flex justify-between items-center px-3 py-2 rounded-md border border-[#E2E8F0] hover:border-[#2B4C3B] hover:bg-[#F9F9F7] text-left transition-colors">
              <span className="font-medium text-[#1A231E]">{d.r}</span>
              <span className="text-xs text-[#718096]">{d.e}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="text-sm text-[#4A5550] mt-6 text-center">
        No account? <Link to="/register" className="text-[#2B4C3B] font-semibold hover:underline">Create one</Link>
      </p>
    </div>
  );
}
