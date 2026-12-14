"use client"

import type React from "react"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import { AlertTriangle, ArrowRight, CalendarDays, Clock, Eye, EyeOff, FileBarChart, Loader2, Lock, UserRound } from "lucide-react"
import { notify } from "@/components/nice-dialogs"
import { mockUsers, setCurrentUser, type User, type Role } from "@/lib/mock-data"
import { gql, useLazyQuery } from "@apollo/client"

const LOGIN_QUERY = gql`
  query Login($username: String!, $password: String!) {
    login(username: $username, password: $password) {
      success
      message
      token
      user {
        id
        username
        role
        email
        permissions
        photo
      }
    }
  }
`;

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState("") // Using as username input
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")

  // Apollo Lazy Query
  const [login, { loading }] = useLazyQuery(LOGIN_QUERY, {
    fetchPolicy: "network-only",
    onCompleted: (data) => {
      const result = data?.login;
      if (result?.success && result?.user) {
        // Map backend user to frontend User type
        const backendUser = result.user;
        const appUser: User = {
          id: backendUser.id,
          zktecoId: "0000", // Default
          name: backendUser.username.toUpperCase(),
          email: backendUser.email || `${backendUser.username}@gestion.com`,
          role: backendUser.role as Role,
          department: backendUser.role === 'admin' ? "Direction" : "Service",
          salary: 0,
          status: "IN",
          permissions: backendUser.permissions,
          avatar: backendUser.photo
        };

        setCurrentUser(appUser);
        router.push("/");
      } else {
        const msg = result?.message || "Échec de la connexion";
        if (msg.toLowerCase().includes("bloqué")) {
          notify("Votre compte a été bloqué. Veuillez contacter l'administrateur.");
        } else {
          setError(/invalid credentials/i.test(msg) ? "Identifiant ou mot de passe incorrect." : msg);
        }
      }
    },
    onError: (err) => {
      console.error(err);
      setError("Erreur de connexion au serveur");
    }
  });

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    // Assume input is username or email. Backend expects username.
    // If user types email "admin@bb.com", we might need to strip or backend handles it.
    // For now, let's treat input as username.
    // Server session (cookie) used by the protected pages such as Congés & Accès.
    fetch("/api/admin/espace/session", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: email, password }),
    }).catch(() => { }).finally(() => login({ variables: { username: email, password } }))
  }



  return (
    <div className="lg">
      <style>{CSS}</style>
      <aside className="lg-hero">
        <div className="lg-brand">
          <span className="lg-logo"><Image src="/images/logo.svg" alt="" width={52} height={52} /></span>
          <div><b>Palmariom Holding</b><small>Gestion des employés</small></div>
        </div>
        <div className="lg-pitch">
          <p className="lg-eye">Espace de gestion</p>
          <h2>Toute votre équipe,<br /><em>en un coup d'œil.</em></h2>
          <ul>
            <li><span><Clock /></span>Présences et pointage du jour</li>
            <li><span><CalendarDays /></span>Planning de la semaine</li>
            <li><span><FileBarChart /></span>Congés, rapport mensuel et paie</li>
          </ul>
        </div>
        <p className="lg-foot">Accès réservé aux responsables</p>
      </aside>

      <main className="lg-side">
        <div className="lg-card">
          <p className="lg-eye dark">Connexion</p>
          <h1>Bienvenue</h1>
          <p className="lg-sub">Entrez votre identifiant et votre mot de passe.</p>

          <form onSubmit={handleLogin}>
            <label htmlFor="email">Nom d'utilisateur ou e-mail</label>
            <div className="lg-field">
              <UserRound aria-hidden />
              <input id="email" type="text" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Votre identifiant" autoComplete="username" autoCapitalize="none" required />
            </div>
            <label htmlFor="password">Mot de passe</label>
            <div className="lg-field">
              <Lock aria-hidden />
              <input id="password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" required />
              <button type="button" onClick={() => setShowPassword(!showPassword)} title={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}>
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {error && <div className="lg-err" role="alert"><AlertTriangle aria-hidden />{error}</div>}
            <button type="submit" className="lg-go" disabled={loading}>
              {loading ? <><Loader2 className="spin" />Connexion…</> : <>Se connecter<ArrowRight /></>}
            </button>
          </form>

          <a className="lg-emp" href="/espace">Vous êtes employé ? <b>Ouvrir l'espace employé</b></a>
        </div>
      </main>
    </div>
  )
}

const CSS = `
.lg{min-height:100dvh;display:grid;grid-template-columns:minmax(0,1fr);background:radial-gradient(1100px 600px at 90% -10%,#d3efe0 0%,transparent 60%),radial-gradient(900px 500px at 0% 100%,#f6ecd0 0%,transparent 55%),#f1f8f4;color:#12332a}
.lg-hero{position:relative;overflow:hidden;display:flex;flex-direction:column;gap:26px;padding:28px 24px 84px;color:#fff;background:linear-gradient(150deg,#04261a 0%,#0b5a3c 62%,#0f7a50 100%)}
.lg-hero:before{content:"";position:absolute;inset:-30% -15% auto auto;width:460px;height:460px;border-radius:50%;background:radial-gradient(closest-side,rgba(233,200,119,.4),transparent);filter:blur(8px)}
.lg-hero:after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:30px 30px;-webkit-mask-image:linear-gradient(180deg,rgba(0,0,0,.75),transparent);mask-image:linear-gradient(180deg,rgba(0,0,0,.75),transparent);pointer-events:none}
.lg-hero>*{position:relative;z-index:1}
.lg-brand{display:flex;align-items:center;gap:13px}
.lg-logo{flex:none;width:54px;height:54px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 0 0 3px rgba(233,200,119,.75),0 12px 24px -12px rgba(0,0,0,.6)}
.lg-logo img{width:100%;height:100%;object-fit:cover}
.lg-brand b{display:block;font-size:17px;font-weight:800;letter-spacing:.01em}
.lg-brand small{display:block;font-size:11px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#e9c877;margin-top:2px}
.lg-eye{margin:0 0 10px;font-size:11px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#e9c877}
.lg-eye.dark{color:#b08a2e}
.lg-pitch h2{margin:0;font-size:30px;line-height:1.14;font-weight:800;letter-spacing:-.01em}
.lg-pitch h2 em{font-style:normal;color:#e9c877}
.lg-pitch ul{display:none;list-style:none;margin:30px 0 0;padding:0;flex-direction:column;gap:12px}
.lg-pitch li{display:flex;align-items:center;gap:13px;padding:11px 14px;border-radius:16px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.15);font-size:15px;font-weight:600;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.lg-pitch li span{flex:none;width:36px;height:36px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05;box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.lg-pitch li svg{width:18px;height:18px}
.lg-foot{display:none;margin:auto 0 0;font-size:12.5px;color:rgba(255,255,255,.6)}
.lg-side{display:flex;justify-content:center;padding:0 16px 32px;margin-top:-56px;position:relative;z-index:2}
.lg-card{width:100%;max-width:440px;align-self:flex-start;background:#fff;border:1px solid #cfe3d8;border-radius:28px;padding:26px 22px 22px;box-shadow:0 1px 2px rgba(5,42,28,.04),0 30px 60px -34px rgba(5,42,28,.6);animation:lgRise .45s cubic-bezier(.2,.8,.2,1) both}
.lg-card h1{margin:0;font-size:28px;font-weight:800;letter-spacing:-.01em;color:#12332a}
.lg-sub{margin:6px 0 20px;font-size:14.5px;color:#4d665d}
.lg-card label{display:block;margin:14px 0 7px;font-size:13.5px;font-weight:700;color:#12332a}
.lg-field{display:flex;align-items:center;gap:10px;height:52px;padding:0 14px;border-radius:15px;border:1px solid #cfe3d8;background:#f8fcfa;transition:border-color .15s,box-shadow .15s,background .15s}
.lg-field:focus-within{border-color:#12a86a;background:#fff;box-shadow:0 0 0 3px rgba(18,168,106,.18)}
.lg-field>svg{flex:none;width:18px;height:18px;color:#0a6a45}
.lg-field input{flex:1;min-width:0;height:100%;border:0;background:none;outline:none;font:inherit;font-size:16px;color:#12332a}
.lg-field input::placeholder{color:#9aaba3}
.lg-field button{flex:none;width:34px;height:34px;border:0;border-radius:10px;background:none;color:#6b8279;display:flex;align-items:center;justify-content:center;cursor:pointer}
.lg-field button:hover{background:#eaf6ef;color:#0a6a45}
.lg-field button svg{width:19px;height:19px}
.lg-err{display:flex;align-items:flex-start;gap:9px;margin-top:14px;padding:11px 13px;border-radius:14px;background:#fef1f0;border:1px solid #f3b9b3;color:#8f1d14;font-size:13.5px;font-weight:600;line-height:1.4}
.lg-err svg{flex:none;width:17px;height:17px;margin-top:1px}
.lg-go{width:100%;height:54px;margin-top:20px;display:flex;align-items:center;justify-content:center;gap:10px;border-radius:16px;border:1px solid #0a6a45;background:linear-gradient(155deg,#12a86a,#0a6a45);color:#fff;font:inherit;font-size:16px;font-weight:800;cursor:pointer;box-shadow:0 14px 26px -14px rgba(10,106,69,.95),inset 0 1px 0 rgba(255,255,255,.22);transition:filter .12s,transform .12s}
.lg-go:hover:not(:disabled){filter:brightness(1.07);transform:translateY(-1px)}
.lg-go:active:not(:disabled){transform:scale(.99)}
.lg-go:disabled{opacity:.6;cursor:wait}
.lg-go:focus-visible{outline:3px solid rgba(233,200,119,.9);outline-offset:2px}
.lg-go svg{width:19px;height:19px}
.lg-go .spin{animation:lgSpin 1s linear infinite}
.lg-emp{display:block;margin-top:18px;padding-top:16px;border-top:1px solid #e3efe8;text-align:center;font-size:13.5px;color:#4d665d;text-decoration:none}
.lg-emp b{color:#0a6a45;font-weight:800}
.lg-emp:hover b{text-decoration:underline}
@keyframes lgRise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes lgSpin{to{transform:rotate(360deg)}}
@media (min-width:640px){.lg-hero{padding:36px 40px 96px}.lg-pitch h2{font-size:38px}.lg-card{padding:34px 34px 28px}}
@media (min-width:1024px){
.lg{grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);padding:20px;gap:20px}
.lg-hero{border-radius:32px;padding:44px 48px;gap:0;min-height:calc(100dvh - 40px)}
.lg-pitch{margin:auto 0}
.lg-pitch h2{font-size:48px}
.lg-pitch ul{display:flex;max-width:420px}
.lg-foot{display:block}
.lg-side{margin-top:0;padding:0 20px;align-items:center}
.lg-card{align-self:center}
}
@media (prefers-reduced-motion:reduce){.lg-card{animation:none}}
`
