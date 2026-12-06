export const OVERLAY = () => {
  const css = `
  #demo-sub{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483000;max-width:78vw;
    background:rgba(12,16,22,.88);color:#fff;font:600 21px/1.35 'Segoe UI',system-ui,sans-serif;text-align:center;
    padding:12px 24px;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.4);pointer-events:none;transition:opacity .25s;opacity:0}
  #demo-cursor{position:fixed;left:0;top:0;z-index:2147483600;pointer-events:none;width:26px;height:26px;
    transition:transform .38s cubic-bezier(.3,.7,.3,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
  .demo-ripple{position:fixed;z-index:2147483500;pointer-events:none;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;
    border:3px solid #f76707;animation:demo-rip .6s ease-out forwards}
  @keyframes demo-rip{to{transform:scale(4);opacity:0}}
  #demo-card{position:fixed;inset:0;z-index:2147483300;display:none;flex-direction:column;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#0f1722,#1d2b3c 60%,#3a2410);color:#fff;font-family:'Segoe UI',system-ui,sans-serif;text-align:center;padding:48px}
  #demo-card h1{font-size:54px;margin:0 0 18px;font-weight:700;letter-spacing:.01em}
  #demo-card p{font-size:24px;margin:0;max-width:900px;line-height:1.45;color:#d7dee8;white-space:pre-line}
  #demo-card .mark{width:38px;height:38px;border:5px solid #f76707;border-radius:7px;margin-bottom:26px}`
  const init = () => {
    if (document.getElementById("demo-sub")) return
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st)
    const sub = document.createElement("div"); sub.id = "demo-sub"; document.body.appendChild(sub)
    const cur = document.createElement("div"); cur.id = "demo-cursor"
    cur.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7 19 3-8 8-3z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>`
    document.body.appendChild(cur)
    const card = document.createElement("div"); card.id = "demo-card"; document.body.appendChild(card)
    const move = (x: number, y: number) => { cur.style.transform = `translate(${x}px,${y}px)` }
    const saved = sessionStorage.getItem("demo-xy")
    if (saved) { const [x, y] = JSON.parse(saved); move(x, y) } else move(640, 360)
    document.addEventListener("mousemove", (e) => { move(e.clientX, e.clientY); sessionStorage.setItem("demo-xy", JSON.stringify([e.clientX, e.clientY])) }, true)
    document.addEventListener("mousedown", (e) => {
      const r = document.createElement("div"); r.className = "demo-ripple"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"
      document.body.appendChild(r); setTimeout(() => r.remove(), 700)
    }, true)
    const w = window as any
    w.__say = (t: string | null) => {
      if (t) sessionStorage.setItem("demo-sub", t); else sessionStorage.removeItem("demo-sub")
      sub.textContent = t || ""; sub.style.opacity = t ? "1" : "0"
    }
    w.__card = (title: string | null, text = "") => {
      if (!title) { card.style.display = "none"; return }
      card.innerHTML = `<div class="mark"></div><h1></h1><p></p>`
      card.querySelector("h1")!.textContent = title; card.querySelector("p")!.textContent = text
      card.style.display = "flex"
    }
    const last = sessionStorage.getItem("demo-sub"); if (last) w.__say(last)
  }
  if (document.body) init(); else document.addEventListener("DOMContentLoaded", init)
}
