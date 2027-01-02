import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Building2, Eye, EyeOff, GraduationCap, KeyRound, LockKeyhole, LogIn, Mail, MailCheck, RotateCw, ShieldCheck, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/primitives/buttons/ripple";
import { Effect } from "@/components/animate-ui/primitives/effects/effect";
import type { AccountWorkspaceRole } from "@/domain/accounts/account-workspaces";
import { normalizeEmailOtp } from "@/domain/accounts/email-verification";
import { setRememberSessionPreference, shouldRememberSession } from "@/data/supabase/auth-session-storage";
import type { WorkspaceAuthController } from "@/features/settings/useWorkspaceAuth";

const PASSWORD_AUTOCOMPLETE = {
  create: ["new", "password"].join("-"),
  current: ["current", "password"].join("-"),
};

export function WorkspaceLoginPanel({ auth, selectedRole, onSelectedRoleChange, presentation = "default", renderEntry }: {
  readonly auth: WorkspaceAuthController;
  readonly selectedRole: AccountWorkspaceRole;
  readonly onSelectedRoleChange: (role: AccountWorkspaceRole) => void;
  readonly presentation?: "default" | "entry";
  readonly renderEntry?: (form: ReactNode, view: "sign-in" | "registration") => ReactNode;
}) {
  const [mode, setMode] = useState<"sign-in" | "create" | "verify">("sign-in");
  const [signInMethod, setSignInMethod] = useState<"password" | "otp">("password");
  const [login, setLogin] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(shouldRememberSession);
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [formError, setFormError] = useState("");
  const loginEmailRef = useRef<HTMLInputElement>(null);
  const [previousVerification, setPreviousVerification] = useState(auth.pendingEmailVerification);

  const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

  function clearFormFeedback() {
    setFormError("");
    if (!auth.loading) auth.clearFeedback();
  }

  // Adjust this form's state on a changed external challenge, before children
  // render. Password state remains in memory for the pending verification only.
  if (previousVerification !== auth.pendingEmailVerification) {
    setPreviousVerification(auth.pendingEmailVerification);
    if (auth.pendingEmailVerification) {
      setEmail(auth.pendingEmailVerification.email);
      setMode("verify");
      setOtp("");
      setResendCooldown(auth.pendingEmailVerification.codeJustSent ? 60 : 0);
    } else if (mode === "verify" && previousVerification) {
      setMode("sign-in");
      setLogin(previousVerification.email);
      if (previousVerification.intent !== "sign-in") setSignInMethod("password");
      setPassword("");
      setOtp("");
      setShowPassword(false);
    }
  }

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((seconds) => Math.max(0, seconds - 1)), 1_000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    if (mode === "sign-in" && !isValidEmail(login)) {
      setFormError("Enter a complete email address, for example name@example.com.");
      loginEmailRef.current?.focus();
      return;
    }
    if (mode === "sign-in" && signInMethod === "password" && password.length < 8) {
      setFormError("Enter your password (minimum 8 characters), or choose Email OTP.");
      return;
    }
    const credentials = { role: selectedRole, login, email, username, password, displayName, rememberSession };
    if (mode === "sign-in" && signInMethod === "password") await auth.signIn(credentials);
    else if (mode === "sign-in") await auth.requestEmailOtp({ ...credentials, email: login, password: "" });
    else if (mode === "create") await auth.signUp(credentials);
    else if (auth.pendingEmailVerification) {
      await auth.verifyEmailOtp({ ...credentials, login: otp });
    } else {
      const sent = await auth.requestEmailOtp(credentials);
      if (sent) setResendCooldown(60);
    }
  }

  async function resendCode() {
    const sent = await auth.requestEmailOtp({ role: selectedRole, login: "", email, username, displayName });
    if (sent) setResendCooldown(60);
  }

  async function forgotPassword() {
    const resetEmail = login.trim().toLowerCase();
    if (!isValidEmail(resetEmail)) {
      setFormError("Enter your account email first, then choose Forgot password.");
      loginEmailRef.current?.focus();
      return;
    }
    setFormError("");
    setPassword("");
    await auth.requestPasswordReset({ role: selectedRole, login: "", email: resetEmail });
  }

  function changeMode(nextMode: "sign-in" | "create") {
    auth.clearEmailVerification();
    setMode(nextMode);
    clearFormFeedback();
    setShowPassword(false);
  }

  function changeSignInMethod(method: "password" | "otp") {
    auth.clearEmailVerification();
    setSignInMethod(method);
    clearFormFeedback();
    setPassword("");
  }

  function changeRole(role: AccountWorkspaceRole) {
    auth.clearEmailVerification();
    onSelectedRoleChange(role);
    setPassword("");
    setOtp("");
    setFormError("");
  }

  function changeRememberSession(remember: boolean) {
    setRememberSession(remember);
    setRememberSessionPreference(remember);
  }

  function leaveVerification() {
    auth.clearEmailVerification();
    setOtp("");
    setMode("sign-in");
  }

  if (auth.identity) {
    return (
      <article className="settings-card workspace-session-card">
        <div className="settings-card-title"><span>{auth.identity.role === "student" ? <GraduationCap /> : <Building2 />}<b>Secure workspace session</b></span><small>Verified by Supabase Auth</small></div>
        <div className="workspace-session-summary"><span><small>Signed in as</small><strong>{auth.identity.displayName || auth.identity.username}</strong><em>@{auth.identity.username} · {auth.identity.email}</em></span><span><small>Access</small><strong>{auth.identity.status === "active" ? auth.identity.plan : `${auth.identity.trialDaysRemaining} trial days left`}</strong><em>{auth.identity.deviceLimit} registered device{auth.identity.deviceLimit === 1 ? "" : "s"} allowed</em></span><Button variant="outline" onClick={() => void auth.signOut()}>Sign out</Button></div>
      </article>
    );
  }

  if (mode === "verify") {
    const verificationPending = auth.pendingEmailVerification;
    const hasVerificationTarget = Boolean(verificationPending);
    const codeJustSent = verificationPending?.codeJustSent ?? false;
    const form = (
      <article className={`settings-card workspace-login-card workspace-otp-card${presentation === "entry" ? " entry-login-card entry-otp-card" : ""}`}>
        <div className="settings-card-title"><span><MailCheck /><b>{verificationPending?.intent === "reset" ? "Reset your password" : "Enter your verification code"}</b></span><small>Email OTP · Supabase Auth</small></div>
        <div className="workspace-otp-intro"><span><KeyRound /></span><div><strong>{verificationPending?.intent === "reset" ? "Password reset code sent" : codeJustSent ? "Check your inbox" : hasVerificationTarget ? "Email verification required" : "Request a verification code"}</strong><p>{codeJustSent ? <>We sent a 6-digit code to <b>{email}</b>. Enter it below to {verificationPending?.intent === "create" ? "activate the account and start the trial" : verificationPending?.intent === "reset" ? "choose a new password" : "open your secure workspace"}.</> : hasVerificationTarget ? <>Enter your current code, or request a fresh code for <b>{email}</b>.</> : "Enter the email address used for your BhashaYantra account."}</p></div></div>
        <form className={`workspace-auth-form workspace-otp-form${verificationPending?.intent === "create" || verificationPending?.intent === "reset" ? " workspace-otp-create-form" : ""}`} onSubmit={(event) => void submit(event)}>
          <label><span>Email address</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" readOnly={hasVerificationTarget} required placeholder="name@example.com" /></label>
          {hasVerificationTarget ? <label><span>6-digit verification code</span><input className="workspace-otp-input" value={otp} onChange={(event) => setOtp(normalizeEmailOtp(event.target.value))} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required placeholder="000000" aria-label="6-digit verification code" /></label> : null}
          {verificationPending?.intent === "create" || verificationPending?.intent === "reset" ? <label><span>{verificationPending.intent === "reset" ? "New password" : "New account password"}</span><span className="workspace-password-field"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required placeholder="Minimum 8 characters" /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff /> : <Eye />}</button></span></label> : null}
          <Button type="submit" disabled={auth.loading || !auth.configured || (hasVerificationTarget && otp.length !== 6)}>{hasVerificationTarget ? <ShieldCheck /> : <MailCheck />}{auth.loading ? "Please wait…" : hasVerificationTarget ? "Verify and continue" : "Send verification code"}</Button>
        </form>
        {hasVerificationTarget ? <div className="workspace-otp-actions"><button type="button" onClick={() => void resendCode()} disabled={auth.loading || resendCooldown > 0}><RotateCw /> {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}</button><small>Codes expire after 5 minutes. Check Spam or Promotions too.</small></div> : null}
        <button className="workspace-auth-back" type="button" onClick={leaveVerification}><ArrowLeft /> Back to sign in</button>
        <div className={`workspace-auth-status ${auth.messageTone}`} role={auth.messageTone === "error" ? "alert" : "status"}><LockKeyhole /><span><strong>{auth.message}</strong><small>The code is verified by Supabase; BhashaYantra never stores it locally.</small></span></div>
      </article>
    );
    return presentation === "entry" && renderEntry ? renderEntry(form, verificationPending?.intent === "create" ? "registration" : "sign-in") : form;
  }

  if (presentation === "entry" && mode === "create") {
    const form = (
      <article className="entry-login-card">
        <Effect delay={370} fade slide={{ direction: "up", offset: 8 }} transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}>
          <div className="entry-login-mode" role="tablist" aria-label="Account action">
            <button type="button" role="tab" aria-selected={false} onClick={() => changeMode("sign-in")}>Sign in</button>
            <button type="button" role="tab" aria-selected className="active" onClick={() => changeMode("create")}>Create account</button>
          </div>
        </Effect>
        <Effect key={`${mode}-${signInMethod}`} fade blur={{ initialBlur: 4 }} slide={{ direction: "up", offset: 7 }} transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }} className="entry-login-form-motion">
          <form className="entry-login-form" onSubmit={(event) => void submit(event)}>
            <label><span>{selectedRole === "student" ? "Full name" : "Administrator name"}</span><span className="entry-field"><GraduationCap /><input value={displayName} onChange={(event) => { setDisplayName(event.target.value); clearFormFeedback(); }} autoComplete="name" required placeholder="Enter your full name" /></span></label>
            <label><span>Username</span><span className="entry-field"><UserPlus /><input name="username" value={username} onChange={(event) => { setUsername(event.target.value); clearFormFeedback(); }} autoComplete="username" required minLength={3} maxLength={32} placeholder="Choose a username" /></span></label>
            <label><span>Email address</span><span className="entry-field"><MailCheck /><input name="email" type="email" value={email} onChange={(event) => { setEmail(event.target.value); clearFormFeedback(); }} autoComplete="email" autoCapitalize="none" spellCheck={false} required placeholder="name@example.com" /></span></label>
            <label><span id="entry-password-label">Password</span><span className="entry-field entry-password-field"><LockKeyhole aria-hidden="true" /><input name="password" aria-labelledby="entry-password-label" type={showPassword ? "text" : "password"} value={password} onChange={(event) => { setPassword(event.target.value); clearFormFeedback(); }} autoComplete={PASSWORD_AUTOCOMPLETE.create} minLength={8} required placeholder="Minimum 8 characters" /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff /> : <Eye />}</button></span></label>
            <label><span>Practice mode / role</span><span className="entry-field entry-role-field">{selectedRole === "student" ? <GraduationCap /> : <Building2 />}<select value={selectedRole} onChange={(event) => changeRole(event.target.value as AccountWorkspaceRole)}><option value="student">Student</option><option value="institute">Institute</option></select></span></label>
            {formError ? <p id="workspace-login-error" className="workspace-auth-inline-error" role="alert">{formError}</p> : null}
            <RippleButton className="entry-submit-button" type="submit" disabled={auth.loading || !auth.configured} aria-busy={auth.loading}>
              <RippleButtonRipples color="rgb(255 242 196 / 34%)" />
              <i aria-hidden="true" />
              {auth.loading ? "Please wait…" : "Create account"}
              <i aria-hidden="true" />
            </RippleButton>
          </form>
        </Effect>
        <button className="entry-create-account-link" type="button" onClick={() => changeMode("sign-in")}>Already registered? <u>Sign in</u> <b aria-hidden="true">›</b></button>
        {!auth.configured || auth.messageTone === "error" || auth.messageTone === "warning" ? <div className={`workspace-auth-status ${auth.configured ? auth.messageTone : "warning"}`} role={auth.configured && auth.messageTone === "error" ? "alert" : "status"}><LockKeyhole /><span><strong>{auth.configured ? auth.message : "Login is temporarily unavailable"}</strong></span></div> : null}
      </article>
    );
    return renderEntry ? renderEntry(form, "registration") : form;
  }

  if (presentation === "entry") {
    const authFeedback = !auth.configured ? "Login is temporarily unavailable" : auth.messageTone === "error" || auth.messageTone === "warning" ? auth.message : "";
    const feedbackIsError = Boolean(formError) || (auth.configured && auth.messageTone === "error");
    const form = (
      <article className="entry-login-card">
        <form className="entry-login-form" onSubmit={(event) => void submit(event)}>
          <label><span>Email address</span><span className="entry-field"><Mail aria-hidden="true" /><input ref={loginEmailRef} name={signInMethod === "password" ? "username" : "email"} type="email" value={login} onChange={(event) => { setLogin(event.target.value); clearFormFeedback(); }} autoComplete={signInMethod === "password" ? "username" : "email"} autoCapitalize="none" spellCheck={false} required placeholder="name@example.com" aria-invalid={Boolean(formError)} aria-describedby={formError ? "workspace-login-error" : undefined} /></span></label>
          {signInMethod === "password" ? (
            <label><span id="entry-password-label">Password</span><span className="entry-field entry-password-field"><LockKeyhole aria-hidden="true" /><input name="password" aria-labelledby="entry-password-label" type={showPassword ? "text" : "password"} value={password} onChange={(event) => { setPassword(event.target.value); clearFormFeedback(); }} autoComplete={PASSWORD_AUTOCOMPLETE.current} minLength={8} required placeholder="Enter your password" /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff /> : <Eye />}</button></span></label>
          ) : null}
          <label className="entry-signin-role"><span>Account type</span><select value={selectedRole} onChange={(event) => changeRole(event.target.value as AccountWorkspaceRole)}><option value="student">Student</option><option value="institute">Institute</option></select></label>
          <div className="entry-signin-options">
            <label className="entry-signin-remember"><input type="checkbox" checked={rememberSession} onChange={(event) => changeRememberSession(event.target.checked)} />Remember me</label>
            {signInMethod === "password" ? <button className="entry-forgot-password" type="button" onClick={() => void forgotPassword()} disabled={auth.loading}>Forgot password?</button> : null}
          </div>
          <button className="entry-signin-submit" type="submit" disabled={auth.loading || !auth.configured} aria-busy={auth.loading}>
            {auth.loading ? "Please wait…" : signInMethod === "password" ? "Sign in" : "Email secure code"}
            <ArrowRight aria-hidden="true" />
          </button>
        </form>
        <button className="entry-signin-alternate" type="button" onClick={() => changeSignInMethod(signInMethod === "password" ? "otp" : "password")}>
          {signInMethod === "password" ? <Mail aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}
          {signInMethod === "password" ? "Continue with email OTP" : "Sign in with password"}
        </button>
        <button className="entry-create-account-link" type="button" onClick={() => changeMode("create")}>
          Create an account
          <ArrowRight aria-hidden="true" />
        </button>
        <div className="entry-signin-feedback">
          {formError || authFeedback ? <div className={`workspace-auth-status ${feedbackIsError ? "error" : "warning"}`} role={feedbackIsError ? "alert" : "status"}>
            <LockKeyhole aria-hidden="true" />
            <span>
              <strong id={formError ? "workspace-login-error" : undefined}>{formError || authFeedback}</strong>
              {formError && !auth.configured ? <small>{authFeedback}</small> : null}
            </span>
          </div> : null}
        </div>
      </article>
    );
    return renderEntry ? renderEntry(form, "sign-in") : form;
  }

  return (
    <article className="settings-card workspace-login-card">
      <div className="workspace-role-grid" role="radiogroup" aria-label="Account type">
        <button type="button" role="radio" aria-checked={selectedRole === "student"} className={selectedRole === "student" ? "active" : ""} onClick={() => changeRole("student")}><GraduationCap /><span><strong>Student</strong><small>Personal learning workspace</small></span></button>
        <button type="button" role="radio" aria-checked={selectedRole === "institute"} className={selectedRole === "institute" ? "active" : ""} onClick={() => changeRole("institute")}><Building2 /><span><strong>Institute</strong><small>Centre administration workspace</small></span></button>
      </div>
      <div className="workspace-auth-tabs"><button type="button" className={mode === "sign-in" ? "active" : ""} onClick={() => changeMode("sign-in")}><LogIn /> Sign in</button><button type="button" className={mode === "create" ? "active" : ""} onClick={() => changeMode("create")}><UserPlus /> Create account</button></div>
      {mode === "sign-in" ? <div className="workspace-signin-method" role="tablist" aria-label="Sign-in method"><button type="button" className={signInMethod === "password" ? "active" : ""} onClick={() => changeSignInMethod("password")}><LockKeyhole /> Password</button><button type="button" className={signInMethod === "otp" ? "active" : ""} onClick={() => changeSignInMethod("otp")}><MailCheck /> Email OTP</button></div> : null}
      <form className="workspace-auth-form" onSubmit={(event) => void submit(event)}>
        {mode === "create" ? <><label><span>{selectedRole === "student" ? "Student name" : "Administrator name"}</span><input value={displayName} onChange={(event) => { setDisplayName(event.target.value); clearFormFeedback(); }} autoComplete="name" required placeholder="Full name" /></label><label><span>Username</span><input value={username} onChange={(event) => { setUsername(event.target.value); clearFormFeedback(); }} autoComplete="username" required minLength={3} maxLength={32} placeholder="amit.kumar" /></label><label><span>Email address</span><input type="email" value={email} onChange={(event) => { setEmail(event.target.value); clearFormFeedback(); }} autoComplete="email" required placeholder="name@example.com" /></label></> : <label><span>Email address</span><input ref={loginEmailRef} type="email" value={login} onChange={(event) => { setLogin(event.target.value); clearFormFeedback(); }} autoComplete="email" required placeholder="name@example.com" aria-invalid={Boolean(formError)} aria-describedby={formError ? "workspace-login-error" : undefined} /></label>}
        {(mode === "create" || signInMethod === "password") ? <label><span>Password</span><span className="workspace-password-field"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => { setPassword(event.target.value); clearFormFeedback(); }} autoComplete={mode === "create" ? PASSWORD_AUTOCOMPLETE.create : PASSWORD_AUTOCOMPLETE.current} minLength={8} required placeholder="Minimum 8 characters" aria-invalid={Boolean(formError && password.length < 8)} /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff /> : <Eye />}</button></span></label> : null}
        {formError ? <p id="workspace-login-error" className="workspace-auth-inline-error" role="alert">{formError}</p> : null}
        <Button type="submit" disabled={auth.loading || !auth.configured}>{mode === "create" ? <UserPlus /> : signInMethod === "password" ? <LogIn /> : <MailCheck />}{auth.loading ? "Please wait…" : mode === "create" ? "Verify email and start trial" : signInMethod === "password" ? "Sign in securely" : "Email me a secure code"}</Button>
      </form>
      {mode === "sign-in" && signInMethod === "password" ? <button className="workspace-auth-verify-link workspace-forgot-password" type="button" onClick={() => void forgotPassword()} disabled={auth.loading}><KeyRound /> Forgot password?</button> : null}
      {!auth.configured || auth.messageTone === "error" || auth.messageTone === "warning" ? <div className={`workspace-auth-status ${auth.configured ? auth.messageTone : "warning"}`} role={auth.configured && auth.messageTone === "error" ? "alert" : "status"}><LockKeyhole /><span><strong>{auth.configured ? auth.message : "Login is temporarily unavailable"}</strong></span></div> : null}
    </article>
  );
}
