import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { CheckCircle2, XCircle, Loader2, Eye, EyeOff, ShieldCheck } from "lucide-react";

type PageState = "loading" | "valid" | "invalid" | "expired" | "success" | "error";

export default function SetupPasswordPage() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [pageState, setPageState] = useState<PageState>("loading");
  const [userInfo, setUserInfo] = useState<{ name: string; email: string; app?: string; next?: string | null } | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const token = new URLSearchParams(window.location.search).get("token") || "";

  useEffect(() => {
    if (!token) { setPageState("invalid"); return; }
    fetch(`/api/auth/setup-password?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (res.ok) {
          const data = await res.json();
          setUserInfo(data);
          setPageState("valid");
        } else if (res.status === 410) {
          setPageState("expired");
        } else {
          const data = await res.json();
          setErrorMsg(data.message || "Invalid link");
          setPageState("invalid");
        }
      })
      .catch(() => { setErrorMsg("Could not reach the server."); setPageState("invalid"); });
  }, [token]);

  const strength = () => {
    if (!password) return 0;
    let s = 0;
    if (password.length >= 8) s++;
    if (/[A-Z]/.test(password)) s++;
    if (/[0-9]/.test(password)) s++;
    if (/[^A-Za-z0-9]/.test(password)) s++;
    return s;
  };

  const strengthLabel = ["", "Weak", "Fair", "Good", "Strong"];
  const strengthColor = ["", "bg-red-500", "bg-amber-400", "bg-blue-500", "bg-emerald-500"];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast({ title: "Password too short", description: "Must be at least 6 characters.", variant: "destructive" });
      return;
    }
    if (password !== confirmPassword) {
      toast({ title: "Passwords don't match", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/setup-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (res.ok) {
        setPageState("success");
      } else {
        toast({ title: "Failed", description: data.message, variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", description: "Please try again.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#09090b] px-4 py-16">
      <div className="w-full max-w-md space-y-6">
        {/* Logo */}
        <div className="text-center">
          <span className="text-2xl font-bold text-white tracking-tight">Zyphos</span>
        </div>

        <Card className="border-zinc-800 bg-zinc-900 shadow-2xl">
          {/* Loading */}
          {pageState === "loading" && (
            <CardContent className="pt-10 pb-10 flex flex-col items-center gap-4">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
              <p className="text-sm text-zinc-400">Verifying your link…</p>
            </CardContent>
          )}

          {/* Invalid / expired */}
          {(pageState === "invalid" || pageState === "expired") && (
            <>
              <CardHeader className="pt-8 pb-2 text-center">
                <XCircle className="w-10 h-10 text-destructive mx-auto mb-2" />
                <h2 className="text-lg font-semibold text-white">
                  {pageState === "expired" ? "Link Expired" : "Invalid Link"}
                </h2>
              </CardHeader>
              <CardContent className="pb-8 text-center space-y-3">
                <p className="text-sm text-zinc-400">
                  {pageState === "expired"
                    ? "This password-setup link has expired (links are valid for 7 days). Please contact your administrator to resend the approval email."
                    : errorMsg || "This link is invalid or has already been used."}
                </p>
                <Button variant="outline" className="border-zinc-700 text-zinc-300 hover:bg-zinc-800" onClick={() => navigate("/")}>
                  Back to Home
                </Button>
              </CardContent>
            </>
          )}

          {/* Success */}
          {pageState === "success" && (
            <>
              <CardHeader className="pt-8 pb-2 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                <h2 className="text-lg font-semibold text-white">Password Set!</h2>
              </CardHeader>
              <CardContent className="pb-8 text-center space-y-4">
                <p className="text-sm text-zinc-400">
                  Your password has been set successfully. You can now sign in to {userInfo?.app || "Zyphos"} with your email and new password.
                </p>
                <Button
                  className="bg-primary hover:bg-primary/90 w-full"
                  onClick={() => {
                    const next = userInfo?.next;
                    if (next && /^https?:\/\//.test(next)) window.location.href = next;
                    else navigate(next || "/super-admin");
                  }}
                  data-testid="button-go-to-login"
                >
                  Go to Login
                </Button>
              </CardContent>
            </>
          )}

          {/* Form */}
          {pageState === "valid" && userInfo && (
            <>
              <CardHeader className="pt-8 pb-2">
                <div className="flex items-center gap-2 mb-1">
                  <ShieldCheck className="w-5 h-5 text-primary" />
                  <h2 className="text-lg font-semibold text-white">Set Up Your Password</h2>
                </div>
                <p className="text-sm text-zinc-400">
                  Welcome, <strong className="text-zinc-200">{userInfo.name}</strong>. Choose a secure password for{" "}
                  <span className="text-zinc-300">{userInfo.email}</span>.
                </p>
              </CardHeader>
              <CardContent className="pb-8">
                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Password */}
                  <div className="space-y-1.5">
                    <Label htmlFor="setup-pwd" className="text-zinc-300">New Password</Label>
                    <div className="relative">
                      <Input
                        id="setup-pwd"
                        type={showPwd ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        required
                        minLength={6}
                        className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500 pr-10"
                        data-testid="input-setup-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                        tabIndex={-1}
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {/* Strength bar */}
                    {password.length > 0 && (
                      <div className="space-y-1">
                        <div className="flex gap-1">
                          {[1, 2, 3, 4].map((i) => (
                            <div
                              key={i}
                              className={`h-1 flex-1 rounded-full transition-colors ${i <= strength() ? strengthColor[strength()] : "bg-zinc-700"}`}
                            />
                          ))}
                        </div>
                        <p className={`text-xs ${strength() >= 3 ? "text-emerald-400" : strength() >= 2 ? "text-blue-400" : "text-amber-400"}`}>
                          {strengthLabel[strength()]}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Confirm */}
                  <div className="space-y-1.5">
                    <Label htmlFor="setup-confirm" className="text-zinc-300">Confirm Password</Label>
                    <div className="relative">
                      <Input
                        id="setup-confirm"
                        type={showConfirm ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        required
                        className={`bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500 pr-10 ${
                          confirmPassword && confirmPassword !== password ? "border-destructive" : ""
                        }`}
                        data-testid="input-setup-confirm-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                        tabIndex={-1}
                      >
                        {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {confirmPassword && confirmPassword !== password && (
                      <p className="text-xs text-destructive">Passwords don't match</p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="w-full bg-primary hover:bg-primary/90"
                    disabled={submitting || password.length < 6 || password !== confirmPassword}
                    data-testid="button-submit-setup-password"
                  >
                    {submitting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Setting Password…</> : "Set Password & Continue"}
                  </Button>
                </form>
              </CardContent>
            </>
          )}
        </Card>

        <p className="text-center text-xs text-zinc-600">
          © {new Date().getFullYear()} Zyphos. All rights reserved.
        </p>
      </div>
    </div>
  );
}
