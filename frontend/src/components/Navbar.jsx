import React from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button } from "./ui/button";
import NotificationBell from "./NotificationBell";
import { LogOut, Menu, X } from "lucide-react";
import { useState } from "react";

const roleLabel = { company: "Company", ngo: "NGO", ca: "Chartered Accountant" };

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);

  const isActive = (p) => loc.pathname === p;
  const linkCls = (p) =>
    `text-sm font-medium transition-colors ${isActive(p) ? "text-[#2B4C3B]" : "text-[#4A5550] hover:text-[#1A231E]"}`;

  return (
    <header className="sticky top-0 z-40 bg-white/70 backdrop-blur-xl border-b border-black/5">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between">
        <Link to="/" data-testid="nav-home-link" className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-md bg-[#2B4C3B] flex items-center justify-center">
            <span className="text-white font-heading font-bold text-base">C</span>
          </div>
          <div className="leading-tight">
            <div className="font-heading font-bold text-[#1A231E] text-base">CSR Bridge</div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#8FB9A8] font-semibold">India</div>
          </div>
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          <Link to="/marketplace" data-testid="nav-marketplace-link" className={linkCls("/marketplace")}>Marketplace</Link>
          {user && (
            <Link to="/dashboard" data-testid="nav-dashboard-link" className={linkCls("/dashboard")}>Dashboard</Link>
          )}
          {user && (
            <Link to="/documents" data-testid="nav-documents-link" className={linkCls("/documents")}>Documents</Link>
          )}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          {user ? (
            <div className="flex items-center gap-3">
              <NotificationBell />
              <div className="text-right leading-tight">
                <div className="text-sm font-semibold text-[#1A231E]" data-testid="nav-user-name">{user.name}</div>
                <div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">{roleLabel[user.role] || user.role}</div>
              </div>
              <Button
                variant="outline"
                size="sm"
                data-testid="nav-logout-btn"
                onClick={async () => { await logout(); navigate("/"); }}
                className="border-[#E2E8F0] text-[#4A5550]"
              >
                <LogOut className="w-4 h-4 mr-1" /> Logout
              </Button>
            </div>
          ) : (
            <>
              <Link to="/login"><Button variant="ghost" size="sm" data-testid="nav-login-btn">Sign in</Button></Link>
              <Link to="/register">
                <Button size="sm" data-testid="nav-register-btn" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white">Get started</Button>
              </Link>
            </>
          )}
        </div>

        <button className="md:hidden p-2" onClick={() => setOpen(!open)} data-testid="nav-mobile-toggle">
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <div className="md:hidden border-t border-black/5 bg-white">
          <div className="px-6 py-4 flex flex-col gap-3">
            <Link to="/marketplace" onClick={() => setOpen(false)} className={linkCls("/marketplace")}>Marketplace</Link>
            {user && <Link to="/dashboard" onClick={() => setOpen(false)} className={linkCls("/dashboard")}>Dashboard</Link>}
            {user && <Link to="/documents" onClick={() => setOpen(false)} className={linkCls("/documents")}>Documents</Link>}
            {user ? (
              <Button onClick={async () => { await logout(); setOpen(false); navigate("/"); }} className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white" data-testid="nav-mobile-logout">Logout</Button>
            ) : (
              <div className="flex gap-2">
                <Link to="/login" className="flex-1"><Button variant="outline" className="w-full">Sign in</Button></Link>
                <Link to="/register" className="flex-1"><Button className="w-full bg-[#2B4C3B] hover:bg-[#1E362A] text-white">Get started</Button></Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
