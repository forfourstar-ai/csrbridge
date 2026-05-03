import React from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/button";
import FeaturedNgos from "../components/FeaturedNgos";
import { ShieldCheck, Building2, HeartHandshake, BadgeCheck, ArrowRight, FileSpreadsheet, Sparkles } from "lucide-react";

const HERO_IMG = "https://images.unsplash.com/photo-1542323228-002ac256e7b8?auto=format&fit=crop&w=1600&q=80";
const IMG_1 = "https://images.unsplash.com/photo-1701922452163-895d70209917?auto=format&fit=crop&w=1200&q=80";
const IMG_2 = "https://images.unsplash.com/photo-1560220604-1985ebfe28b1?auto=format&fit=crop&w=1200&q=80";

export default function Landing() {
  return (
    <div className="relative">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 fade-up">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-[#E2E8F0] bg-white text-xs font-semibold text-[#2B4C3B]" data-testid="hero-badge">
              <Sparkles className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Companies Act 2013 · CSR Section 135</span>
            </div>
            <h1 className="mt-6 text-5xl sm:text-6xl lg:text-[76px] leading-[1.02] font-heading font-bold text-[#1A231E] tracking-tight">
              Fund impact.<br />
              <span className="text-[#2B4C3B]">Prove compliance.</span>
            </h1>
            <p className="mt-6 text-lg text-[#4A5550] max-w-xl leading-relaxed">
              India's first trust-first marketplace connecting <strong className="text-[#1A231E]">companies</strong>, verified <strong className="text-[#1A231E]">NGOs</strong>, and certified <strong className="text-[#1A231E]">Chartered Accountants</strong> — so every CSR rupee is deployed with confidence and audited to the last mile.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register">
                <Button size="lg" data-testid="hero-primary-cta" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white px-7 h-12">
                  Join the Bridge <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </Link>
              <Link to="/marketplace">
                <Button size="lg" variant="outline" data-testid="hero-secondary-cta" className="border-2 border-[#2B4C3B] text-[#2B4C3B] h-12 px-7 hover:bg-white">
                  Browse Projects
                </Button>
              </Link>
            </div>
            <div className="mt-10 grid grid-cols-3 gap-6 max-w-lg">
              {[
                { n: "₹29,000 Cr+", l: "Annual CSR in India" },
                { n: "3-sided", l: "Trust workflow" },
                { n: "100%", l: "CA-audited trail" },
              ].map((s, i) => (
                <div key={i} className="border-l-2 border-[#8FB9A8] pl-4">
                  <div className="text-2xl font-heading font-bold text-[#1A231E]">{s.n}</div>
                  <div className="text-xs text-[#718096] mt-1">{s.l}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 relative fade-up-delay-2">
            <div className="relative rounded-2xl overflow-hidden shadow-2xl">
              <img src={HERO_IMG} alt="Corporate volunteering" className="w-full h-[520px] object-cover" />
              <div className="absolute inset-0 bg-gradient-to-tr from-[#1A231E]/40 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 bg-white/95 backdrop-blur rounded-xl p-5 border border-white/40 shadow-lg">
                <div className="flex items-start gap-3">
                  <BadgeCheck className="w-5 h-5 text-[#1F7A54] flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <a href="https://www.gramassociation.org" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 group">
                      <img src="https://www.gramassociation.org/logo-Display.png" alt="GRAM Association logo" className="h-5 w-5 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                      <span className="text-sm font-semibold text-[#1A231E] group-hover:text-[#2B4C3B] transition-colors">GRAM Association · Verified</span>
                    </a>
                    <div className="text-xs text-[#718096] mt-0.5">Spring Water Revival in 10 Jharkhand Villages</div>
                    <div className="mt-2 text-xs text-[#2B4C3B] font-semibold">₹38 Lakhs · 14 months · 4,500 beneficiaries</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="absolute -top-4 -left-6 bg-[#D97757] text-white px-4 py-2 rounded-md shadow-lg text-sm font-semibold rotate-[-3deg] hidden lg:block">
              CA-certified
            </div>
          </div>
        </div>
      </section>

      {/* Three pillars */}
      <section className="border-y border-[#E2E8F0] bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-20 grid grid-cols-1 md:grid-cols-3 gap-0 divide-y md:divide-y-0 md:divide-x divide-[#E2E8F0]">
          {[
            { icon: Building2, title: "For Companies", desc: "Input your CSR budget, get AI-matched verified projects, pledge interest, and download compliance-ready reports.", cta: "Start as Company", link: "/register?role=company" },
            { icon: HeartHandshake, title: "For NGOs", desc: "Build a verified profile, list funded-ready projects, share impact updates and attract Fortune 500 partners.", cta: "List your NGO", link: "/register?role=ngo" },
            { icon: ShieldCheck, title: "For Chartered Accountants", desc: "Review NGO documents, approve verification, audit CSR fund flows and issue platform-stamped compliance reports.", cta: "Join as CA", link: "/register?role=ca" },
          ].map((p, i) => (
            <div key={i} className="p-8 md:p-10 fade-up" data-testid={`pillar-${p.title.toLowerCase().replace(/\s+/g, "-")}`}>
              <div className="h-10 w-10 rounded-md bg-[#F9F9F7] border border-[#E2E8F0] flex items-center justify-center">
                <p.icon className="w-5 h-5 text-[#2B4C3B]" />
              </div>
              <h3 className="mt-5 text-xl font-heading font-semibold text-[#1A231E]">{p.title}</h3>
              <p className="mt-3 text-sm text-[#4A5550] leading-relaxed">{p.desc}</p>
              <Link to={p.link} className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-[#2B4C3B] hover:text-[#1E362A]">
                {p.cta} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Featured NGOs rail — credibility proof for visiting CFOs */}
      <FeaturedNgos />

      {/* Workflow */}
      <section className="py-24 bg-[#F9F9F7]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">How it works</div>
            <h2 className="mt-3 text-4xl sm:text-5xl font-heading font-bold text-[#1A231E] tracking-tight">
              Three roles. One audit trail.
            </h2>
          </div>
          <div className="mt-14 grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              { n: "01", t: "NGO lists project", d: "Upload registration, 80G, FCRA, bank proof and project brief." },
              { n: "02", t: "CA verifies", d: "A certified CA reviews documents and issues an on-platform badge." },
              { n: "03", t: "Company discovers", d: "AI matches your budget & industry to the right verified projects." },
              { n: "04", t: "Fund & report", d: "Express interest, pledge, track progress and export Section 135 reports." },
            ].map((s, i) => (
              <div key={i} className="bg-white border border-[#E2E8F0] rounded-lg p-6 card-hover">
                <div className="text-xs font-mono text-[#D97757] font-bold">{s.n}</div>
                <h4 className="mt-3 font-heading font-semibold text-[#1A231E] text-lg">{s.t}</h4>
                <p className="mt-2 text-sm text-[#4A5550] leading-relaxed">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Showcase */}
      <section className="py-24 bg-white border-t border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5">
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Why CSR Bridge</div>
            <h2 className="mt-3 text-4xl sm:text-5xl font-heading font-bold text-[#1A231E] tracking-tight">A platform built for boardroom scrutiny.</h2>
            <ul className="mt-8 space-y-4">
              {[
                { t: "Verified NGOs only", d: "Each NGO passes a CA review before funding eligibility." },
                { t: "AI budget matching", d: "Claude Sonnet 4.5 surfaces projects that align to your focus & spend." },
                { t: "Compliance reports", d: "Export board-ready Section 135 PDFs with impact + fund trail." },
                { t: "Role-based document vault", d: "Agreements, reports, certificates — always audit-ready." },
              ].map((f, i) => (
                <li key={i} className="flex gap-3">
                  <BadgeCheck className="w-5 h-5 text-[#1F7A54] flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#1A231E]">{f.t}</div>
                    <div className="text-sm text-[#4A5550]">{f.d}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="lg:col-span-7 grid grid-cols-2 gap-4">
            <img src={IMG_1} alt="Rural school" className="rounded-lg object-cover h-72 w-full" />
            <img src={IMG_2} alt="Community impact" className="rounded-lg object-cover h-72 w-full mt-8" />
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-[#2B4C3B] text-white">
        <div className="max-w-5xl mx-auto px-6 lg:px-8 py-20 text-center">
          <FileSpreadsheet className="w-8 h-8 text-[#8FB9A8] mx-auto" />
          <h2 className="mt-4 text-4xl sm:text-5xl font-heading font-bold tracking-tight">
            CSR compliance shouldn't feel like a spreadsheet war.
          </h2>
          <p className="mt-5 text-base text-white/75 max-w-2xl mx-auto">
            Join CSR Bridge today and turn your mandated 2% into measurable, verified, reportable impact.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Link to="/register">
              <Button size="lg" data-testid="cta-register-btn" className="bg-[#D97757] hover:bg-[#C26649] text-white h-12 px-8">Get started free</Button>
            </Link>
            <Link to="/marketplace">
              <Button size="lg" variant="outline" data-testid="cta-browse-btn" className="border-white/40 text-white hover:bg-white/10 h-12 px-8">Browse projects</Button>
            </Link>
          </div>
          <p className="mt-10 text-xs text-white/50 max-w-2xl mx-auto">
            Platform facilitates CSR connections; compliance verified by certified professionals.
          </p>
        </div>
      </section>

      <footer className="bg-[#1A231E] text-white/60 py-8 text-center text-xs">
        © {new Date().getFullYear()} CSR Bridge India. All rights reserved.
      </footer>
    </div>
  );
}
