"use client";

import React, { useEffect, useState } from "react";
import { UserCheck, ShieldCheck, Laptop, KeyRound, Save, Trash2, MapPin, Users } from "lucide-react";
import { formatDateIST } from "@/lib/format";

interface ProfileData {
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  department: string;
  seatPreference: string | null;
  mealPreference: string | null;
  twoFactorEnabled: boolean;
}

interface ActiveSession {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface SavedAddr {
  id: string;
  label: string;
  address: string;
  city: string;
}

interface SavedPax {
  id: string;
  fullName: string;
  ageCategory: string;
  idType?: string | null;
  idLast4?: string | null;
  accessibilityNeeds?: string | null;
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [addresses, setAddresses] = useState<SavedAddr[]>([]);
  const [passengers, setPassengers] = useState<SavedPax[]>([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [consent, setConsent] = useState({
    emailConfirmations: true,
    smsAlerts: false,
    whatsappAlerts: false,
    aiPreferenceMemory: true,
    dataRetentionDays: 365,
  });
  const [errorMsg, setErrorMsg] = useState("");

  const [addrForm, setAddrForm] = useState({ label: "Home", address: "", city: "" });
  const [paxForm, setPaxForm] = useState({
    fullName: "",
    ageCategory: "adult",
    idType: "Aadhaar",
    idNumber: "",
    accessibilityNeeds: "",
  });

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [disablePass, setDisablePass] = useState("");

  const loadAll = async () => {
    const [pRes, sRes, aRes, pxRes, cRes] = await Promise.all([
      fetch("/api/profile"),
      fetch("/api/profile/sessions"),
      fetch("/api/profile/addresses"),
      fetch("/api/profile/passengers"),
      fetch("/api/profile/consent"),
    ]);
    if (pRes.ok) setProfile((await pRes.json()).profile);
    if (sRes.ok) setSessions((await sRes.json()).sessions || []);
    if (aRes.ok) setAddresses((await aRes.json()).addresses || []);
    if (pxRes.ok) setPassengers((await pxRes.json()).passengers || []);
    if (cRes.ok) setConsent((await cRes.json()).consent);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setStatusMsg("");
    setErrorMsg("");
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: profile.fullName,
        phone: profile.phone,
        department: profile.department,
        seatPreference: profile.seatPreference,
        mealPreference: profile.mealPreference,
      }),
    });
    if (res.ok) setStatusMsg("Profile and traveler preferences saved.");
    else setErrorMsg((await res.json()).error || "Save failed");
  };

  const addAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/profile/addresses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(addrForm),
    });
    if (res.ok) {
      setAddrForm({ label: "Office", address: "", city: "" });
      loadAll();
    }
  };

  const deleteAddress = async (id: string) => {
    await fetch(`/api/profile/addresses?id=${id}`, { method: "DELETE" });
    loadAll();
  };

  const addPassenger = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/profile/passengers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(paxForm),
    });
    if (res.ok) {
      setPaxForm({ fullName: "", ageCategory: "adult", idType: "Aadhaar", idNumber: "", accessibilityNeeds: "" });
      loadAll();
    }
  };

  const deletePassenger = async (id: string) => {
    await fetch(`/api/profile/passengers?id=${id}`, { method: "DELETE" });
    loadAll();
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg("");
    setErrorMsg("");
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (res.ok) {
      setStatusMsg("Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
    } else setErrorMsg((await res.json()).error || "Password update failed");
  };

  const start2faSetup = async () => {
    const res = await fetch("/api/auth/2fa/setup", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setQrDataUrl(data.qrDataUrl);
      setTotpSecret(data.secret);
    }
  };

  const confirm2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/auth/2fa/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: totpCode }),
    });
    if (res.ok) {
      setQrDataUrl("");
      setTotpSecret("");
      setTotpCode("");
      setStatusMsg("Two-Factor Authentication (2FA) enabled.");
      loadAll();
    } else setErrorMsg((await res.json()).error || "Invalid code");
  };

  const disable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/auth/2fa/disable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: disablePass }),
    });
    if (res.ok) {
      setDisablePass("");
      setStatusMsg("Two-Factor Authentication disabled.");
      loadAll();
    } else setErrorMsg((await res.json()).error || "Could not disable 2FA");
  };

  const revokeSession = async (id?: string) => {
    const url = id ? `/api/profile/sessions?id=${id}` : "/api/profile/sessions";
    if ((await fetch(url, { method: "DELETE" })).ok) loadAll();
  };

  if (!profile) return <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <UserCheck className="w-6 h-6 text-blue-600" /> Account, Saved Places, Passengers &amp; 2FA
        </h1>
        <p className="text-sm text-slate-500">
          Save frequent addresses (Home/Office), family passengers, accessibility needs, and manage 2FA &amp; active sessions
        </p>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Saved Addresses (Home / Office) & Saved Family Passengers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 cos-card space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <MapPin className="w-4 h-4 text-blue-600" /> Saved Addresses ({addresses.length})
          </h2>
          <form onSubmit={addAddress} className="space-y-2 text-xs">
            <div className="flex gap-2">
              <select
                value={addrForm.label}
                onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}
                className="px-2 py-1.5 cos-input"
              >
                <option value="Home">Home</option>
                <option value="Office">Office</option>
                <option value="Airport">Airport</option>
                <option value="Family">Family</option>
              </select>
              <input
                required
                value={addrForm.city}
                onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                placeholder="City (e.g., Mehsana)"
                className="flex-1 px-2.5 py-1.5 cos-input"
              />
            </div>
            <div className="flex gap-2">
              <input
                required
                value={addrForm.address}
                onChange={(e) => setAddrForm({ ...addrForm, address: e.target.value })}
                placeholder="Street / Landmark / Society"
                className="flex-1 px-2.5 py-1.5 cos-input"
              />
              <button type="submit" className="px-3 py-1.5 cos-btn-primary font-medium">
                Save
              </button>
            </div>
          </form>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {addresses.map((a) => (
              <div key={a.id} className="py-2 flex justify-between items-center gap-2">
                <div>
                  <p className="font-semibold">{a.label} ({a.city})</p>
                  <p className="text-slate-500">{a.address}</p>
                </div>
                <button onClick={() => deleteAddress(a.id)} className="text-red-500">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 cos-card space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" /> Saved Family &amp; Frequent Passengers ({passengers.length})
          </h2>
          <form onSubmit={addPassenger} className="space-y-2 text-xs">
            <div className="flex gap-2">
              <input
                required
                value={paxForm.fullName}
                onChange={(e) => setPaxForm({ ...paxForm, fullName: e.target.value })}
                placeholder="Passenger Full Name"
                className="flex-1 px-2.5 py-1.5 cos-input"
              />
              <select
                value={paxForm.ageCategory}
                onChange={(e) => setPaxForm({ ...paxForm, ageCategory: e.target.value })}
                className="px-2 py-1.5 cos-input"
              >
                <option value="adult">Adult</option>
                <option value="senior">Senior Citizen</option>
                <option value="child">Child</option>
                <option value="infant">Infant</option>
              </select>
            </div>
            <div className="flex gap-2">
              <select
                value={paxForm.idType}
                onChange={(e) => setPaxForm({ ...paxForm, idType: e.target.value })}
                className="px-2 py-1.5 cos-input"
              >
                <option value="Aadhaar">Aadhaar</option>
                <option value="PAN">PAN</option>
                <option value="Passport">Passport</option>
                <option value="Driving License">Driving License</option>
              </select>
              <input
                value={paxForm.idNumber}
                onChange={(e) => setPaxForm({ ...paxForm, idNumber: e.target.value })}
                placeholder="Gov ID Number (AES-256 Encrypted)"
                className="flex-1 px-2.5 py-1.5 cos-input"
              />
            </div>
            <div className="flex gap-2">
              <input
                value={paxForm.accessibilityNeeds}
                onChange={(e) => setPaxForm({ ...paxForm, accessibilityNeeds: e.target.value })}
                placeholder="Accessibility / Walking Note (optional)"
                className="flex-1 px-2.5 py-1.5 cos-input"
              />
              <button type="submit" className="px-3 py-1.5 cos-btn-primary font-medium">
                Add
              </button>
            </div>
          </form>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {passengers.map((p) => (
              <div key={p.id} className="py-2 flex justify-between items-center gap-2">
                <div>
                  <p className="font-semibold">
                    {p.fullName} <span className="uppercase text-[10px] text-blue-600">({p.ageCategory})</span>
                  </p>
                  {p.idLast4 && <p className="text-[11px] text-slate-500">{p.idType || "ID"}: •••• {p.idLast4} (Encrypted)</p>}
                  {p.accessibilityNeeds && <p className="text-slate-500">{p.accessibilityNeeds}</p>}
                </div>
                <button onClick={() => deletePassenger(p.id)} className="text-red-500">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Traveler Profile */}
      <form
        onSubmit={saveProfile}
        className="p-5 cos-card space-y-4"
      >
        <h2 className="font-semibold text-sm">Traveler Profile &amp; Preferences</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            required
            value={profile.fullName}
            onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
            placeholder="Full Name"
            className="px-3 py-2 cos-input text-sm"
          />
          <input
            value={profile.phone || ""}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
            placeholder="+91 98XXXXXXXX"
            className="px-3 py-2 cos-input text-sm"
          />
          <select
            value={profile.seatPreference || ""}
            onChange={(e) => setProfile({ ...profile, seatPreference: e.target.value })}
            className="px-3 py-2 cos-input text-sm"
          >
            <option value="">Seat Preference</option>
            <option value="Window / Lower Berth">Window / Lower Berth</option>
            <option value="Aisle / Side Lower">Aisle / Side Lower</option>
          </select>
          <select
            value={profile.mealPreference || ""}
            onChange={(e) => setProfile({ ...profile, mealPreference: e.target.value })}
            className="px-3 py-2 cos-input text-sm"
          >
            <option value="">Meal Preference</option>
            <option value="Vegetarian">Vegetarian</option>
            <option value="Jain Meal">Jain Meal</option>
            <option value="Non-Vegetarian">Non-Vegetarian</option>
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-2 px-4 py-2 cos-btn-primary text-sm font-medium"
        >
          <Save className="w-4 h-4" /> Save Profile
        </button>
      </form>

      {/* 2FA & Password */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 cos-card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600" /> Two-Factor Auth (2FA)
            </h2>
            <span className="text-xs font-semibold">
              {profile.twoFactorEnabled ? "Enabled" : "Off"}
            </span>
          </div>
          {!profile.twoFactorEnabled ? (
            !qrDataUrl ? (
              <button
                onClick={start2faSetup}
                className="px-4 py-2 cos-btn-primary text-xs font-medium"
              >
                Set Up Authenticator App
              </button>
            ) : (
              <form onSubmit={confirm2fa} className="space-y-3">
                <img src={qrDataUrl} alt="2FA QR" className="w-36 h-36 bg-white p-1 rounded" />
                <code className="block text-[11px] bg-slate-100 dark:bg-slate-800 p-1.5 rounded break-all">
                  {totpSecret}
                </code>
                <div className="flex gap-2">
                  <input
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="6-digit code"
                    className="flex-1 px-2.5 py-1.5 cos-input text-xs font-mono"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs">
                    Confirm
                  </button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={disable2fa} className="flex gap-2">
              <input
                type="password"
                required
                value={disablePass}
                onChange={(e) => setDisablePass(e.target.value)}
                placeholder="Password to disable 2FA"
                className="flex-1 px-2.5 py-1.5 cos-input text-xs"
              />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs">
                Disable
              </button>
            </form>
          )}
        </div>

        <form
          onSubmit={changePassword}
          className="p-5 cos-card space-y-3"
        >
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-600" /> Change Password
          </h2>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current Password"
            className="w-full px-3 py-2 cos-input text-xs"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New Password (min 8 chars)"
            className="w-full px-3 py-2 cos-input text-xs"
          />
          <button type="submit" className="px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium">
            Update Password
          </button>
        </form>
      </div>

      {/* Notification & DPDP Privacy Consent Controls */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await fetch("/api/profile/consent", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(consent),
          });
          if (res.ok) setStatusMsg("Notification & data privacy consents saved.");
        }}
        className="p-5 cos-card space-y-3 text-xs"
      >
        <h2 className="font-semibold text-sm">Notification Consents &amp; Data Retention (India DPDP)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={consent.emailConfirmations}
              onChange={(e) => setConsent({ ...consent, emailConfirmations: e.target.checked })}
            />
            <span>Receive booking confirmations by Email</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={consent.smsAlerts}
              onChange={(e) => setConsent({ ...consent, smsAlerts: e.target.checked })}
            />
            <span>Consent to SMS delay &amp; boarding alerts</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={consent.whatsappAlerts}
              onChange={(e) => setConsent({ ...consent, whatsappAlerts: e.target.checked })}
            />
            <span>Consent to WhatsApp itinerary updates</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={consent.aiPreferenceMemory}
              onChange={(e) => setConsent({ ...consent, aiPreferenceMemory: e.target.checked })}
            />
            <span>Allow TravelOne AI to remember travel preferences</span>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="inline-flex items-center gap-2">
            <span>Passenger Data Retention:</span>
            <select
              value={consent.dataRetentionDays}
              onChange={(e) =>
                setConsent({ ...consent, dataRetentionDays: Number(e.target.value) })
              }
              className="cos-input px-2.5 py-1"
            >
              <option value={90}>90 Days</option>
              <option value={180}>180 Days</option>
              <option value={365}>1 Year (Recommended)</option>
              <option value={1095}>3 Years (Tax Audit)</option>
            </select>
          </label>
          <button type="submit" className="cos-btn-primary px-4 py-1.5 text-xs">
            Save Consent Preferences
          </button>
        </div>
      </form>

      {/* Active Sessions */}
      <div className="p-5 cos-card space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Laptop className="w-4 h-4 text-blue-600" /> Active Sessions ({sessions.length})
          </h2>
          {sessions.length > 1 && (
            <button onClick={() => revokeSession()} className="text-xs text-red-600 hover:underline">
              Sign out other devices
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {sessions.map((s) => (
            <div key={s.id} className="py-2 flex justify-between items-center">
              <div>
                <p className="font-medium">
                  {s.userAgent || "Browser"} {s.isCurrent && "(Current)"}
                </p>
                <p className="text-slate-500">Signed in {formatDateIST(s.createdAt)}</p>
              </div>
              {!s.isCurrent && (
                <button onClick={() => revokeSession(s.id)} className="text-red-600 hover:underline">
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
