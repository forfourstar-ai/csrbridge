import React from "react";
import { useAuth } from "../context/AuthContext";
import { Navigate } from "react-router-dom";
import CompanyDashboard from "./CompanyDashboard";
import NgoDashboard from "./NgoDashboard";
import CaDashboard from "./CaDashboard";

export default function DashboardRouter() {
  const { user } = useAuth();
  if (!user) return null;
  if (!user.onboarded) return <Navigate to="/onboarding" replace />;
  if (user.role === "company") return <CompanyDashboard />;
  if (user.role === "ngo") return <NgoDashboard />;
  if (user.role === "ca") return <CaDashboard />;
  return <div className="p-10 text-center">Unknown role</div>;
}
