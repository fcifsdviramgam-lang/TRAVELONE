"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useEffect, useState } from "react";
import { Building2, Bus, Plus, IndianRupee, CheckCircle2 } from "lucide-react";
import { formatINR } from "@/lib/format";

interface PartnerPayload {
  partner: {
    id: string;
    businessName: string;
    operatorType: string;
    gstNumber?: string | null;
    licenseNumber?: string | null;
    contactPhone: string;
    city: string;
    approvalStatus: string;
    commissionPct: number;
    vehicles: {
      id: string;
      vehicleNumber: string;
      vehicleType: string;
      capacity: number;
      driverName: string;
      driverPhone: string;
      isAc: boolean;
    }[];
    routes: {
      id: string;
      mode: string;
      originCity: string;
      destCity: string;
      departureTime: string;
      durationMin: number;
      fareInr: number;
      seatsAvailable: number;
      isAc: boolean;
    }[];
  } | null;
  incomingSegments: {
    id: string;
    fromName: string;
    toName: string;
    fareInr: number;
    status: string;
    booking: { bookingCode: string; passengerCount: number; status: string };
  }[];
  grossInr: number;
  netEarningsInr: number;
}

export default function PartnerPortalPage() {
  const { notify } = useUiFeedback();
  const [data, setData] = useState<PartnerPayload | null>(null);
  const [msg, setMsg] = useState("");

  const [bizForm, setBizForm] = useState({
    businessName: "",
    operatorType: "bus_operator",
    gstNumber: "",
    licenseNumber: "",
    contactPhone: "",
    city: "",
  });

  const [vehForm, setVehForm] = useState({
    vehicleNumber: "",
    vehicleType: "AC Sleeper Bus",
    capacity: "36",
    driverName: "",
    driverPhone: "",
    isAc: true,
    accessible: false,
  });

  const [routeForm, setRouteForm] = useState({
    mode: "private_bus",
    originCity: "Ahmedabad",
    destCity: "Udaipur",
    departureTime: "08:00",
    durationMin: "270",
    fareInr: "650",
    seatsAvailable: "30",
    isAc: true,
    refundable: true,
  });

  const loadPartner = async () => {
    const res = await fetch("/api/partner");
    if (res.ok) setData(await res.json());
  };

  useEffect(() => {
    loadPartner();
  }, []);

  const registerPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/partner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "register_partner", ...bizForm }),
    });
    if (res.ok) {
      setMsg("Partner onboarding submitted for Administrator approval.");
      loadPartner();
    } else notify((await res.json()).error || "Submission failed", "error");
  };

  const addVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/partner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_vehicle",
        ...vehForm,
        capacity: Number(vehForm.capacity),
      }),
    });
    if (res.ok) {
      setVehForm({ ...vehForm, vehicleNumber: "", driverName: "", driverPhone: "" });
      loadPartner();
    }
  };

  const addRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/partner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_route",
        ...routeForm,
        durationMin: Number(routeForm.durationMin),
        fareInr: Number(routeForm.fareInr),
        seatsAvailable: Number(routeForm.seatsAvailable),
      }),
    });
    if (res.ok) {
      setMsg("Route published! Once your partner profile is approved, it appears live in TravelOne Journey Planner.");
      loadPartner();
    }
  };

  if (!data) return <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Building2 className="w-6 h-6 text-blue-600" /> Transportation Partner Portal
        </h1>
        <p className="text-sm text-slate-500">
          Onboard your bus, cab, shuttle, rental, or ferry operation to publish fares directly inside TravelOne
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}

      {!data.partner ? (
        <form
          onSubmit={registerPartner}
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-w-2xl space-y-4"
        >
          <h2 className="font-semibold text-sm">Partner Business Onboarding Application</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <input
              required
              value={bizForm.businessName}
              onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })}
              placeholder="Business / Fleet Name *"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <select
              value={bizForm.operatorType}
              onChange={(e) => setBizForm({ ...bizForm, operatorType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="bus_operator">Private Bus Operator</option>
              <option value="cab_fleet">Intercity / Local Cab Fleet</option>
              <option value="shuttle">Airport / Railway Shuttle</option>
              <option value="rental">Self-Drive / Scooter Rental</option>
              <option value="ferry">Ferry / Water Operator</option>
              <option value="regional">Regional Transport Service</option>
            </select>
            <input
              required
              value={bizForm.city}
              onChange={(e) => setBizForm({ ...bizForm, city: e.target.value })}
              placeholder="Primary Operating City *"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              required
              value={bizForm.contactPhone}
              onChange={(e) => setBizForm({ ...bizForm, contactPhone: e.target.value })}
              placeholder="Dispatch Contact Phone *"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              value={bizForm.gstNumber}
              onChange={(e) => setBizForm({ ...bizForm, gstNumber: e.target.value })}
              placeholder="GSTIN (Optional)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              value={bizForm.licenseNumber}
              onChange={(e) => setBizForm({ ...bizForm, licenseNumber: e.target.value })}
              placeholder="Permit / Operator License No."
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            Submit Partner Application
          </button>
        </form>
      ) : (
        <div className="space-y-6">
          {/* Status & Earnings Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Business &amp; Verification</p>
              <p className="font-bold mt-1">{data.partner.businessName}</p>
              <span
                className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  data.partner.approvalStatus === "approved"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {data.partner.approvalStatus}
              </span>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Fleet / Active Routes</p>
              <p className="text-xl font-bold mt-1">
                {data.partner.vehicles.length} / {data.partner.routes.length}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Gross Bookings</p>
              <p className="text-xl font-bold mt-1">{formatINR(data.grossInr)}</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">
                Net Settlement (after {data.partner.commissionPct}% fee)
              </p>
              <p className="text-xl font-bold text-emerald-600 mt-1">
                {formatINR(data.netEarningsInr)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Manage Routes */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-600" /> Publish Route &amp; Fare
              </h2>
              <form onSubmit={addRoute} className="grid grid-cols-2 gap-2.5 text-xs">
                <select
                  value={routeForm.mode}
                  onChange={(e) => setRouteForm({ ...routeForm, mode: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="private_bus">Private Bus</option>
                  <option value="cab">Intercity Cab</option>
                  <option value="shuttle">Airport/Rail Shuttle</option>
                  <option value="carpool">Shared Taxi</option>
                  <option value="ferry">Ferry</option>
                </select>
                <input
                  type="time"
                  value={routeForm.departureTime}
                  onChange={(e) => setRouteForm({ ...routeForm, departureTime: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  required
                  value={routeForm.originCity}
                  onChange={(e) => setRouteForm({ ...routeForm, originCity: e.target.value })}
                  placeholder="Origin City"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  required
                  value={routeForm.destCity}
                  onChange={(e) => setRouteForm({ ...routeForm, destCity: e.target.value })}
                  placeholder="Destination City"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="number"
                  required
                  value={routeForm.durationMin}
                  onChange={(e) => setRouteForm({ ...routeForm, durationMin: e.target.value })}
                  placeholder="Duration (min)"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="number"
                  required
                  value={routeForm.fareInr}
                  onChange={(e) => setRouteForm({ ...routeForm, fareInr: e.target.value })}
                  placeholder="Fare (₹)"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="col-span-2 py-2 rounded-lg bg-blue-600 text-white font-semibold"
                >
                  Publish Partner Route
                </button>
              </form>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {data.partner.routes.map((r) => (
                  <div key={r.id} className="py-2 flex justify-between">
                    <span>
                      <strong>{r.originCity} → {r.destCity}</strong> ({r.mode} • {r.departureTime} • {r.seatsAvailable} seats)
                    </span>
                    <span className="font-bold">{formatINR(r.fareInr)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Manage Vehicles & Drivers */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Bus className="w-4 h-4 text-blue-600" /> Register Vehicle &amp; Driver
              </h2>
              <form onSubmit={addVehicle} className="grid grid-cols-2 gap-2.5 text-xs">
                <input
                  required
                  value={vehForm.vehicleNumber}
                  onChange={(e) => setVehForm({ ...vehForm, vehicleNumber: e.target.value })}
                  placeholder="Reg No. (GJ-02-XX-1234)"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  required
                  value={vehForm.vehicleType}
                  onChange={(e) => setVehForm({ ...vehForm, vehicleType: e.target.value })}
                  placeholder="Vehicle Type"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  required
                  value={vehForm.driverName}
                  onChange={(e) => setVehForm({ ...vehForm, driverName: e.target.value })}
                  placeholder="Driver Full Name"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  required
                  value={vehForm.driverPhone}
                  onChange={(e) => setVehForm({ ...vehForm, driverPhone: e.target.value })}
                  placeholder="Driver Mobile"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="col-span-2 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold"
                >
                  Add Vehicle to Fleet
                </button>
              </form>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {data.partner.vehicles.map((v) => (
                  <div key={v.id} className="py-2 flex justify-between">
                    <span>
                      <strong>{v.vehicleNumber}</strong> ({v.vehicleType}, {v.capacity} seats)
                    </span>
                    <span className="text-slate-500">{v.driverName}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Incoming Partner Bookings */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-600" /> Incoming Bookings ({data.incomingSegments.length})
            </h2>
            {!data.incomingSegments.length ? (
              <p className="text-xs text-slate-500">No traveler bookings on your published routes yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {data.incomingSegments.map((seg) => (
                  <div key={seg.id} className="py-2.5 flex justify-between items-center">
                    <div>
                      <span className="font-bold">{seg.booking.bookingCode}</span> • {seg.fromName} → {seg.toName} ({seg.booking.passengerCount} pax)
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{formatINR(seg.fareInr)}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 uppercase text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> {seg.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
