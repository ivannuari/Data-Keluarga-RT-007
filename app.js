(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var ALL = "all";
  var BUCKET = "bukti";

  var conf = window.APP_CONFIG || {};
  var configured = !!(conf.SUPABASE_URL && conf.SUPABASE_KEY &&
    conf.SUPABASE_URL.indexOf("GANTI") < 0 && conf.SUPABASE_KEY.indexOf("GANTI") < 0);
  var sb = (configured && window.supabase && window.supabase.createClient)
    ? window.supabase.createClient(conf.SUPABASE_URL, conf.SUPABASE_KEY) : null;

  var state = {
    tx: [], cfg: { namaRT: "", saldoAwal: 0 }, period: null, periodChosen: false,
    loaded: false, loadError: false,
    admin: false, email: "", signedIn: false,
    editing: null, confirmDel: null, saving: false, opener: null,
    berita: [], bLoaded: false, bError: null, bLimit: 8, bOpen: {}, bEdit: null, bConfirmDel: null, bSaving: false,
    warga: [], wLoaded: false, wError: null, wEdit: null, wConfirmDel: null, wSaving: false, wLimit: 100,
    wf: { q: "", umur: "", min: "", max: "", gang: "", mukim: "", rumah: "", ktp: "", ronda: "", sort: "nama" }
  };

  // ---------- helpers ----------
  function h(tag, props) {
    var e = document.createElement(tag);
    var p = props || {};
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      if (k === "class") e.className = v;
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, "");
      else if (v !== false && v != null) e.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach(function (kid) {
        if (kid == null || kid === false) return;
        e.append(typeof kid === "object" ? kid : String(kid));
      });
    }
    return e;
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function isoDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function todayISO() { return isoDate(new Date()); }
  function rp(n) { return (n < 0 ? "-" : "") + "Rp " + Math.abs(n).toLocaleString("id-ID"); }
  function digits(v) { return String(v || "").replace(/\D/g, ""); }
  function fmtInput(v) { var d = digits(v).replace(/^0+(?=\d)/, ""); return d ? Number(d).toLocaleString("id-ID") : ""; }
  function monthLabel(key) {
    if (key === ALL) return "Semua periode";
    var p = key.split("-").map(Number);
    return new Date(p[0], p[1] - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  }
  function dateLabel(s) {
    var p = s.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  }
  function longDate(s) {
    var p = s.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  function ncmp(a, b) { return String(a || "").localeCompare(String(b || ""), "id", { numeric: true, sensitivity: "base" }); }
  function mask(s) { return s ? "••••" + String(s).slice(-4) : ""; }
  function pick(name) { var r = document.querySelector('input[name="' + name + '"]:checked'); return r ? r.value : ""; }
  function setPick(name, val) { var r = document.querySelector('input[name="' + name + '"][value="' + val + '"]'); if (r) r.checked = true; }
  function rnd(n) { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; }
  function flash(msg, kind) {
    var el = $("#flash");
    if (!msg) { el.hidden = true; return; }
    el.className = "notice" + (kind ? " " + kind : "");
    el.textContent = msg;
    el.hidden = false;
  }
  function flashTemp(msg, kind) {
    flash(msg, kind);
    setTimeout(function () { var el = $("#flash"); if (el.textContent === msg) flash(""); }, 3500);
  }
  function proofUrl(path) { return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl; }
  function setOptions(sel, opts, keep) {
    var cur = keep ? sel.value : "";
    sel.textContent = "";
    opts.forEach(function (o) { sel.append(h("option", { value: o[0] }, o[1])); });
    if (keep && opts.some(function (o) { return o[0] === cur; })) sel.value = cur;
  }

  // ---------- keuangan: perhitungan ----------
  function validTx() {
    return state.tx.filter(function (t) {
      return t && typeof t.tanggal === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.tanggal) &&
        isFinite(t.nominal) && (t.jenis === "masuk" || t.jenis === "keluar");
    });
  }
  function months() {
    var set = {};
    validTx().forEach(function (t) { set[t.tanggal.slice(0, 7)] = 1; });
    return Object.keys(set).sort().reverse();
  }
  function compute(period) {
    var base = Number(state.cfg.saldoAwal) || 0;
    var sorted = validTx().slice().sort(function (a, b) {
      return a.tanggal.localeCompare(b.tanggal) || (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0);
    });
    var run = base;
    var all = sorted.map(function (t) {
      run += t.jenis === "masuk" ? t.nominal : -t.nominal;
      return Object.assign({}, t, { saldo: run });
    });
    var rows = period === ALL ? all : all.filter(function (t) { return t.tanggal.slice(0, 7) === period; });
    var opening = base;
    if (period !== ALL) {
      all.forEach(function (t) {
        if (t.tanggal.slice(0, 7) < period) opening += t.jenis === "masuk" ? t.nominal : -t.nominal;
      });
    }
    var masuk = 0, keluar = 0;
    rows.forEach(function (t) { if (t.jenis === "masuk") masuk += t.nominal; else keluar += t.nominal; });
    return { rows: rows, opening: opening, masuk: masuk, keluar: keluar, closing: opening + masuk - keluar };
  }

  // ======================================================================
  // KEUANGAN
  // ======================================================================
  function renderPeriod() {
    var ms = months();
    if (!state.periodChosen || (state.period !== ALL && ms.indexOf(state.period) < 0)) {
      state.period = ms[0] || ALL;
    }
    var sel = $("#period");
    sel.textContent = "";
    sel.append(h("option", { value: ALL }, "Semua periode"));
    ms.forEach(function (m) { sel.append(h("option", { value: m }, monthLabel(m))); });
    sel.value = state.period;
  }
  function renderSummary(c) {
    $("#s-open").textContent = rp(c.opening);
    $("#s-in").textContent = rp(c.masuk);
    $("#s-out").textContent = rp(c.keluar);
    $("#s-close").textContent = rp(c.closing);
  }
  function proofCell(t) {
    if (!t.bukti_path) return h("span", { class: "muted" }, "-");
    if (t.bukti_tipe && t.bukti_tipe.indexOf("image/") === 0) {
      return h("button", { type: "button", class: "linkbtn", onclick: function (ev) { openProof(t, ev.currentTarget); } }, "Lihat");
    }
    return h("a", { class: "linkbtn", href: proofUrl(t.bukti_path), target: "_blank", rel: "noopener" }, "Lihat PDF");
  }
  function rowEl(t) {
    var isIn = t.jenis === "masuk";
    var tr = h("tr", { class: state.editing && state.editing.id === t.id ? "editing" : "" },
      h("td", { class: "date" }, dateLabel(t.tanggal)),
      h("td", {}, t.keterangan || h("span", { class: "muted" }, "-")),
      h("td", {}, t.pihak || h("span", { class: "muted" }, "-"), h("div", { class: "sub2" }, isIn ? "Sumber dana" : "Tujuan dana")),
      h("td", { class: "r in" }, isIn ? rp(t.nominal) : ""),
      h("td", { class: "r out" }, isIn ? "" : rp(t.nominal)),
      h("td", { class: "r" }, rp(t.saldo)),
      h("td", {}, proofCell(t))
    );
    if (state.admin) {
      var act = h("div", { class: "rowact" });
      if (state.confirmDel === t.id) {
        act.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { doDelete(t); } }, "Ya, hapus"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.confirmDel = null; renderAll(); } }, "Batal")
        );
      } else {
        act.append(
          h("button", { type: "button", class: "btn ghost small", onclick: function () { startEdit(t); } }, "Ubah"),
          h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.confirmDel = t.id; renderAll(); } }, "Hapus")
        );
      }
      tr.append(h("td", { class: "r" }, act));
    }
    return tr;
  }
  function renderTable(c) {
    var wrap = $("#tablewrap");
    wrap.textContent = "";
    $("#ledger-title").textContent = "Buku kas " + monthLabel(state.period).toLowerCase();
    $("#ledger-count").textContent = state.loaded && !state.loadError ? c.rows.length + " transaksi" : "";
    if (!sb) {
      wrap.append(h("p", { class: "empty" }, "Portal belum terhubung ke Supabase. Isi file config.js sesuai panduan di README."));
      return;
    }
    if (state.loadError) { wrap.append(h("p", { class: "empty" }, "Data belum bisa dimuat. Periksa koneksi internet lalu muat ulang halaman.")); return; }
    if (!state.loaded) { wrap.append(h("p", { class: "empty" }, "Memuat data keuangan...")); return; }
    if (!c.rows.length) {
      wrap.append(h("p", { class: "empty" },
        state.admin && !validTx().length
          ? "Belum ada transaksi. Catat pemasukan atau pengeluaran pertama lewat formulir di atas."
          : "Belum ada transaksi pada periode ini."));
      return;
    }
    var head = ["Tanggal", "Keterangan", "Sumber / tujuan dana", "Masuk", "Keluar", "Saldo", "Bukti"];
    var tr = h("tr", {});
    head.forEach(function (t, i) { tr.append(h("th", { class: i >= 3 && i <= 5 ? "r" : "" }, t)); });
    if (state.admin) tr.append(h("th", { class: "r" }, "Aksi"));
    var tbody = h("tbody", {});
    c.rows.forEach(function (t) { tbody.append(rowEl(t)); });
    wrap.append(h("table", {}, h("thead", {}, tr), tbody));
  }
  function renderPihakList() {
    var jenis = currentJenis();
    var seen = {};
    validTx().forEach(function (t) { if (t.jenis === jenis && t.pihak) seen[t.pihak] = 1; });
    var dl = $("#pihak-list");
    dl.textContent = "";
    Object.keys(seen).sort().forEach(function (p) { dl.append(h("option", { value: p })); });
  }
  function svgEl(tag, attrs, kids) {
    var el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { el.setAttribute(k, String(attrs[k])); });
    if (kids) kids.forEach(function (c) { if (c != null) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function shortRp(n) {
    if (n >= 1000000) return (n / 1000000).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt";
    if (n >= 1000) return Math.round(n / 1000).toLocaleString("id-ID") + " rb";
    return String(n);
  }
  function shortMonth(key) {
    var p = key.split("-").map(Number);
    return new Date(p[0], p[1] - 1, 1).toLocaleDateString("id-ID", { month: "short", year: "2-digit" });
  }
  function renderBarChart() {
    var wrap = $("#fc-bar-wrap");
    wrap.textContent = "";
    var byMonth = {};
    validTx().forEach(function (t) {
      var m = t.tanggal.slice(0, 7);
      if (!byMonth[m]) byMonth[m] = { masuk: 0, keluar: 0 };
      if (t.jenis === "masuk") byMonth[m].masuk += t.nominal;
      else byMonth[m].keluar += t.nominal;
    });
    var keys = Object.keys(byMonth).sort().slice(-6);
    if (!keys.length) return;
    $("#fc-bar-sub").textContent = keys.length > 1
      ? keys.length + " bulan terakhir (klik batang untuk pilih periode)"
      : monthLabel(keys[0]);

    var W = 460, H = 200, padL = 46, padR = 12, padT = 16, padB = 28;
    var cw = W - padL - padR, ch = H - padT - padB;
    var maxVal = 1;
    keys.forEach(function (k) { maxVal = Math.max(maxVal, byMonth[k].masuk, byMonth[k].keluar); });
    // Bulatkan batas atas sumbu Y agar rapi
    var mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
    maxVal = Math.ceil(maxVal / mag) * mag;

    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, class: "fchart-svg", role: "img", "aria-label": "Grafik batang pemasukan dan pengeluaran bulanan" });
    for (var g = 0; g <= 3; g++) {
      var val = (maxVal / 3) * g;
      var y = padT + ch - (ch * g) / 3;
      svg.appendChild(svgEl("line", { x1: padL, y1: y.toFixed(1), x2: W - padR, y2: y.toFixed(1), class: "fc-grid" }));
      svg.appendChild(svgEl("text", { x: padL - 6, y: (y + 4).toFixed(1), "text-anchor": "end", class: "fc-ax" }, [shortRp(val)]));
    }

    var slotW = cw / keys.length;
    var bw = Math.min(22, Math.max(10, Math.floor((slotW - 14) / 2)));
    var gap = 4;
    keys.forEach(function (k, idx) {
      var d = byMonth[k];
      var cx = padL + slotW * idx + slotW / 2;
      if (state.period === k) {
        svg.appendChild(svgEl("rect", {
          x: (padL + slotW * idx + 3).toFixed(1), y: padT - 4,
          width: (slotW - 6).toFixed(1), height: ch + 6, rx: 6, class: "fc-hl"
        }));
      }
      var hIn = Math.max(d.masuk > 0 ? 3 : 0, (d.masuk / maxVal) * ch);
      var hOut = Math.max(d.keluar > 0 ? 3 : 0, (d.keluar / maxVal) * ch);
      var xIn = cx - bw - gap / 2, xOut = cx + gap / 2;
      var tip = monthLabel(k) + "\nPemasukan: " + rp(d.masuk) + "\nPengeluaran: " + rp(d.keluar);

      var rIn = svgEl("rect", { x: xIn.toFixed(1), y: (padT + ch - hIn).toFixed(1), width: bw, height: hIn.toFixed(1), rx: 4, class: "fc-bar-in" }, [svgEl("title", {}, [tip])]);
      var rOut = svgEl("rect", { x: xOut.toFixed(1), y: (padT + ch - hOut).toFixed(1), width: bw, height: hOut.toFixed(1), rx: 4, class: "fc-bar-out" }, [svgEl("title", {}, [tip])]);
      function pickMonth() { state.period = k; state.periodChosen = true; renderFinance(); }
      rIn.addEventListener("click", pickMonth);
      rOut.addEventListener("click", pickMonth);
      svg.appendChild(rIn);
      svg.appendChild(rOut);
      svg.appendChild(svgEl("text", {
        x: cx.toFixed(1), y: H - 8, "text-anchor": "middle",
        class: "fc-ax" + (state.period === k ? " fc-ax-act" : "")
      }, [shortMonth(k)]));
    });
    wrap.appendChild(svg);
  }
  function renderDonutChart(c) {
    var wrap = $("#fc-donut-wrap");
    wrap.textContent = "";
    $("#fc-donut-sub").textContent = monthLabel(state.period);
    var total = c.masuk + c.keluar;
    var pctIn = total ? Math.round((c.masuk / total) * 100) : 0;
    var pctOut = total ? 100 - pctIn : 0;

    var r = 46, circ = 2 * Math.PI * r;
    var lenIn = total ? (c.masuk / total) * circ : 0;
    var lenOut = total ? circ - lenIn : 0;
    var svg = svgEl("svg", { viewBox: "0 0 124 124", width: 124, height: 124, role: "img", "aria-label": "Proporsi pemasukan dan pengeluaran" });
    svg.appendChild(svgEl("circle", { cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--track)", "stroke-width": 16 }));
    if (total > 0) {
      if (lenOut > 0) {
        svg.appendChild(svgEl("circle", {
          cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--out)", "stroke-width": 16,
          "stroke-dasharray": lenOut.toFixed(2) + " " + circ.toFixed(2),
          "stroke-dashoffset": (-lenIn).toFixed(2),
          transform: "rotate(-90 62 62)"
        }));
      }
      if (lenIn > 0) {
        svg.appendChild(svgEl("circle", {
          cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--in)", "stroke-width": 16,
          "stroke-dasharray": lenIn.toFixed(2) + " " + circ.toFixed(2),
          transform: "rotate(-90 62 62)"
        }));
      }
    }
    var ringBox = h("div", { class: "fc-ring-box" },
      svg,
      h("div", { class: "fc-ring-center" },
        h("strong", {}, total ? pctIn + "%" : "0%"),
        h("span", {}, "Masuk")));
    var stats = h("div", { class: "fc-donut-stats" },
      h("div", { class: "fc-stat in" }, h("span", { class: "lbl" }, "Masuk (" + pctIn + "%)"), h("strong", {}, rp(c.masuk))),
      h("div", { class: "fc-stat out" }, h("span", { class: "lbl" }, "Keluar (" + pctOut + "%)"), h("strong", {}, rp(c.keluar))),
      h("div", { class: "fc-stat" }, h("span", { class: "lbl" }, "Selisih"), h("strong", { style: "color:" + (c.masuk - c.keluar >= 0 ? "var(--in)" : "var(--out)") }, (c.masuk - c.keluar >= 0 ? "+" : "-") + rp(Math.abs(c.masuk - c.keluar)))));
    wrap.append(h("div", { class: "fc-donut-top" }, ringBox, stats));

    // Top 4 pos pemasukan/pengeluaran terbesar pada periode terpilih
    var posMap = {};
    c.rows.forEach(function (t) {
      var label = (t.pihak || "Lainnya").trim();
      var key = t.jenis + "|" + label;
      if (!posMap[key]) posMap[key] = { jenis: t.jenis, label: label, total: 0 };
      posMap[key].total += t.nominal;
    });
    var topPos = Object.keys(posMap).map(function (k) { return posMap[k]; })
      .sort(function (a, b) { return b.total - a.total; }).slice(0, 4);
    if (topPos.length) {
      var maxP = topPos[0].total || 1;
      var bd = h("div", { class: "fc-breakdown" }, h("span", { class: "fc-bd-title" }, "Pos terbesar periode ini"));
      topPos.forEach(function (p) {
        var pct = Math.max(4, Math.round((p.total / maxP) * 100));
        bd.append(h("div", { class: "fc-bd-row" },
          h("div", { class: "fc-bd-head" },
            h("span", { class: "fc-bd-name" }, (p.jenis === "masuk" ? "+ " : "- ") + p.label),
            h("span", { class: "fc-bd-val" }, rp(p.total))),
          h("div", { class: "fc-bd-track" },
            h("div", { class: "fc-bd-fill " + (p.jenis === "masuk" ? "in" : "out"), style: "width:" + pct + "%" }))));
      });
      wrap.append(bd);
    }
  }
  function renderCharts(c) {
    var box = $("#f-charts");
    var show = !!(state.loaded && !state.loadError && validTx().length);
    box.hidden = !show;
    if (!show) return;
    renderBarChart();
    renderDonutChart(c);
  }
  function renderFinance() {
    renderPeriod();
    var c = compute(state.period);
    renderSummary(c);
    renderCharts(c);
    renderTable(c);
    renderPihakList();
    $("#exportbar").hidden = !(state.loaded && !state.loadError);
    $("#btn-pdf").hidden = !(window.jspdf && window.jspdf.jsPDF);
  }
  var GANG_ICONS = ["rajawali", "kasuari", "merpati", "merak", "nuri", "falcon"];
  function gangIcon(gang) {
    var s = String(gang || "").toLowerCase();
    for (var i = 0; i < GANG_ICONS.length; i++) {
      if (s.indexOf(GANG_ICONS[i]) >= 0) return "assets/gang/" + GANG_ICONS[i] + ".png";
    }
    return null;
  }
  function pengurusIcon(peran, gang) {
    if (peran === "ketua") return "assets/gang/ketua.png";
    if (peran === "wakil") return "assets/gang/wakil.png";
    if (peran === "pic") return gangIcon(gang);
    return null;
  }
  function applyAuthUi() {
    $("#adminPanel").hidden = !state.admin;
    $("#settings").hidden = !state.admin;
    $("#btn-login").hidden = state.signedIn || !sb;
    $("#btn-logout").hidden = !state.signedIn;
    var badge = $("#roleBadge");
    badge.hidden = !state.signedIn;
    var pr = state.profile || {};
    badge.textContent = state.staff
      ? state.label + (pr.nama ? " : " + pr.nama : "")
      : "Warga";
    $("#wf-nik").closest("label").hidden = !state.admin;
    if (!state.admin) $("#wf-nik").checked = false;
    var wl = $("#welcome");
    wl.hidden = !state.signedIn;
    var oldAv = wl.querySelector(".welcome-avatar");
    if (oldAv) oldAv.remove();
    if (state.staff) {
      var gIco = pengurusIcon(state.role, pr.gang);
      if (gIco) wl.prepend(h("img", { src: gIco, alt: state.label, class: "welcome-avatar" }));
      $("#welcome-role").textContent = state.label + (pr.nama ? ", " + pr.nama : "");
      var accInfo = state.email ? "Email akun: " + state.email + " · " : "";
      $("#welcome-sub").textContent = accInfo + (state.admin
        ? "Akses penuh: keuangan, berita, pengumuman, kontak penting, laporan, data warga, dan daftar pengurus."
        : (state.role === "pic"
          ? "Akses Anda: menulis berita, menginput data warga, inventaris, dan mengatur jadwal ronda."
          : "Akses Anda: menulis berita, menginput data warga, dan inventaris."));
    } else if (state.signedIn) {
      var cw = state.wargaAkun || {};
      var st = cw.status === "terverifikasi" ? "Terverifikasi" : cw.status === "ditolak" ? "Ditolak" : "Menunggu verifikasi pengurus";
      $("#welcome-role").textContent = (cw.nama_kepala || state.email) + " (" + st + ")";
      $("#welcome-sub").textContent = "Email akun: " + state.email
        + (cw.gang || cw.no_rumah ? " · " + [cw.gang, cw.no_rumah ? "No. " + cw.no_rumah : ""].filter(Boolean).join(" ") : "");
    }
    if (state.signedIn) $("#loginPanel").hidden = true;
  }

  // ---------- bukti ----------
  function openProof(t, opener) {
    state.opener = opener || null;
    var url = proofUrl(t.bukti_path);
    $("#proof").setAttribute("aria-label", "Bukti transaksi");
    $("#proof-img").alt = "Bukti transaksi";
    $("#proof-img").src = url;
    $("#proof-open").href = url;
    $("#proof-cap").textContent = dateLabel(t.tanggal) + " · " + (t.pihak || "") + " · " + rp(t.nominal);
    $("#proof").hidden = false;
    $("#proof-x").focus();
  }
  function closeProof() {
    $("#proof").hidden = true;
    $("#proof-img").removeAttribute("src");
    if (state.opener) state.opener.focus();
  }

  // ---------- data keuangan ----------
  async function fetchTx() {
    var out = [], from = 0, size = 1000;
    for (;;) {
      var r = await sb.from("transaksi").select("*")
        .order("tanggal", { ascending: true }).order("created_at", { ascending: true })
        .range(from, from + size - 1);
      if (r.error) throw r.error;
      out = out.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return out;
  }
  async function loadAll() {
    if (!sb) { renderAll(); return; }
    try {
      var res = await Promise.all([fetchTx(), sb.from("pengaturan").select("*").eq("id", 1).maybeSingle()]);
      if (res[1].error) throw res[1].error;
      state.tx = res[0];
      var d = res[1].data || {};
      state.cfg = { namaRT: d.nama_rt || "", saldoAwal: Number(d.saldo_awal) || 0 };
      if (state.loadError) flash("");
      state.loadError = false;
      state.loaded = true;
      fillSettings();
    } catch (e) {
      state.loadError = true;
      state.loaded = true;
      console.error("Gagal memuat data:", e);
      var code = e && e.code ? String(e.code) : "";
      var hint = "Periksa koneksi internet atau pengaturan Supabase.";
      if (code === "42501") hint = "Izin akses tabel belum diberikan. Jalankan ulang supabase-setup.sql versi terbaru di SQL Editor.";
      else if (code === "42P01" || code === "PGRST205") hint = "Tabel belum dibuat. Jalankan supabase-setup.sql di SQL Editor.";
      var detail = e && (e.code || e.message) ? " [" + [e.code, e.message].filter(Boolean).join(": ") + "]" : "";
      flash("Data belum bisa dimuat. " + hint + detail, "err");
    }
    renderAll();
  }
  function fillSettings() {
    if (!state.admin) return;
    if (document.activeElement !== $("#c-nama")) $("#c-nama").value = state.cfg.namaRT;
    if (document.activeElement !== $("#c-saldo")) $("#c-saldo").value = state.cfg.saldoAwal ? fmtInput(state.cfg.saldoAwal) : "";
  }

  // ---------- login ----------
  async function loadWargaAkun(session) {
    state.wargaAkun = null;
    if (!sb || !state.signedIn) return;
    try {
      var pending = null;
      try { pending = JSON.parse(localStorage.getItem("wargaseven_pending_verif") || "null"); } catch (e) { pending = null; }
      if (pending && pending.nama) {
        await sb.rpc("daftar_verifikasi_warga", {
          p_nama_kepala: pending.nama,
          p_gang: pending.gang || "",
          p_no_rumah: pending.rumah || "",
          p_kk_last4: pending.kk4 || ""
        });
        try { localStorage.removeItem("wargaseven_pending_verif"); } catch (e2) { /* abaikan */ }
      }
      var r = await sb.from("akun_warga").select("*").eq("user_id", session.user.id).maybeSingle();
      if (!r.error && r.data) state.wargaAkun = r.data;
      if (state.wargaAkun && state.wargaAkun.status === "terverifikasi") loadKeluargaSaya();
    } catch (e) { /* tabel akun_warga belum dibuat */ }
  }
  async function loadKeluargaSaya() {
    state.keluarga = [];
    if (!sb || !state.signedIn) return;
    try {
      var r = await sb.rpc("keluarga_saya");
      if (!r.error && Array.isArray(r.data)) {
        state.keluarga = r.data;
        if (activeTab() === "profil") renderProfil();
      }
    } catch (e) { /* abaikan */ }
  }
  async function loadPendingWargaAkun() {
    state.pendingWarga = [];
    state.pendingWargaErr = null;
    if (!sb || !state.staff) return;
    try {
      var r = await sb.from("akun_warga").select("*").eq("status", "menunggu").order("created_at", { ascending: false });
      if (r.error) throw r.error;
      state.pendingWarga = Array.isArray(r.data) ? r.data : [];
    } catch (e) {
      state.pendingWargaErr = e || {};
    }
    if (activeTab() === "profil") renderProfil();
  }
  async function refreshAuth(session) {
    state.signedIn = !!(session && session.user);
    state.user = state.signedIn ? session.user : null;
    state.email = state.signedIn ? (session.user.email || "") : "";
    state.admin = false; state.staff = false; state.role = ""; state.label = ""; state.profile = null; state.wargaAkun = null;
    if (state.signedIn) {
      var r = await sb.rpc("profil_saya");
      if (r.error) {
        // supabase-tahap4.sql belum dijalankan: pakai pemeriksa lama supaya pengurus tidak terkunci.
        var r0 = await sb.rpc("is_admin");
        if (r0.data === true) state.profile = { peran: "ketua", label: "Pengurus", nama: null, gang: null };
      } else if (r.data && typeof r.data === "object") {
        state.profile = r.data;
      }
    }
    if (state.profile) {
      state.staff = true;
      state.role = state.profile.peran;
      state.label = state.profile.label || "Pengurus";
      state.admin = state.role === "ketua" || state.role === "wakil";
    }
    if (state.signedIn) {
      await loadWargaAkun(session);
      loadIuran();
    }
    // Data warga hanya dimuat untuk pengurus. Pengunjung biasa tidak pernah meminta tabel ini.
    if (state.staff) { if (!state.wLoaded) loadWarga(); loadPendingWargaAkun(); } else { clearWarga(); state.pendingWarga = []; }
    if (state.admin) { if (!state.gLoaded) loadPengurus(); } else { clearPengurus(); }
    if (!canAturRonda()) clearRondaAdmin();
    if (state.admin) { if (!state.iAdmLoaded) loadIklanAdmin(); } else { clearIklanAdmin(); }
    loadRonda();
    // Pengurus membaca tabel laporan lengkap, warga membaca tampilan publik.
    if (state.lSrc && state.lSrc !== (state.admin ? "laporan" : "laporan_publik")) { state.lManage = null; state.lDraft = null; loadLaporan(); }
    applyAuthUi();
    fillSettings();
    renderAll();
    syncPushToken();
  }
  async function onLogin(ev) {
    ev.preventDefault();
    var msg = $("#login-msg");
    var email = $("#l-email").value.trim();
    var pass = $("#l-pass").value;
    if (!email || !pass) { msg.textContent = "Isi email dan kata sandi."; return; }
    var btn = $("#login-submit");
    btn.disabled = true; msg.textContent = "Memeriksa...";
    var r = await sb.auth.signInWithPassword({ email: email, password: pass });
    btn.disabled = false;
    if (r.error) { msg.textContent = "Email atau kata sandi salah."; return; }
    msg.textContent = "";
    $("#l-pass").value = "";
    $("#loginPanel").hidden = true;
  }
  async function onGoogleLogin() {
    if (!sb) return;
    var btn = $("#btn-login-google"), btnUp = $("#btn-signup-google"), msg = $("#login-msg");
    if (btn) btn.disabled = true;
    if (btnUp) btnUp.disabled = true;
    if (msg) msg.textContent = "Membuka login Google...";
    try {
      var cap = window.Capacitor;
      var isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
      if (isNative && cap.Plugins && cap.Plugins.Browser) {
        var resNat = await sb.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: "id.rt007.warga://login-callback", skipBrowserRedirect: true }
        });
        if (resNat && resNat.error) throw resNat.error;
        if (resNat && resNat.data && resNat.data.url) {
          await cap.Plugins.Browser.open({ url: resNat.data.url });
          if (btn) btn.disabled = false;
          if (btnUp) btnUp.disabled = false;
          if (msg) msg.textContent = "Selesaikan login Google di browser, lalu kembali ke aplikasi.";
          return;
        }
      }
      var res = await sb.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin + window.location.pathname }
      });
      if (res && res.error) throw res.error;
    } catch (e) {
      if (btn) btn.disabled = false;
      if (btnUp) btnUp.disabled = false;
      if (msg) msg.textContent = "Login Google belum aktif di Supabase atau gagal dibuka.";
    }
  }
  (function initNativeOAuthCallback() {
    var cap = window.Capacitor;
    var AppPlugin = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.App;
    if (!AppPlugin) return;
    AppPlugin.addListener("appUrlOpen", async function (ev) {
      var urlStr = (ev && ev.url) || "";
      if (urlStr.indexOf("id.rt007.warga://login-callback") !== 0) return;
      try {
        if (cap.Plugins.Browser && cap.Plugins.Browser.close) {
          await cap.Plugins.Browser.close().catch(function () {});
        }
        var u = new URL(urlStr);
        var code = u.searchParams.get("code");
        var hashParams = new URLSearchParams((u.hash || "").replace(/^#/, ""));
        var at = hashParams.get("access_token");
        var rt = hashParams.get("refresh_token");
        if (code && sb && sb.auth && sb.auth.exchangeCodeForSession) {
          var r1 = await sb.auth.exchangeCodeForSession(code);
          if (r1 && r1.error) throw r1.error;
        } else if (at && rt && sb && sb.auth && sb.auth.setSession) {
          var r2 = await sb.auth.setSession({ access_token: at, refresh_token: rt });
          if (r2 && r2.error) throw r2.error;
        }
        if ($("#loginPanel")) $("#loginPanel").hidden = true;
        flashTemp("Berhasil masuk dengan akun Google.", "ok");
      } catch (e) {
        flash("Login Google gagal diselesaikan di aplikasi: " + (e && e.message ? e.message : "coba lagi."), "err");
      }
    });
  })();
  function switchAuthTab(mode) {
    var up = mode === "up";
    $("#auth-tab-in").setAttribute("aria-selected", String(!up));
    $("#auth-tab-up").setAttribute("aria-selected", String(up));
    $("#login-pane-in").hidden = up;
    $("#login-pane-up").hidden = !up;
    $("#login-msg").textContent = "";
    $("#reg-msg").textContent = "";
    $("#login-sub").textContent = up
      ? "Daftar akun warga (Suami atau Istri sesuai data KK) dengan email masing-masing."
      : "Masuk dengan email & kata sandi atau akun Google Anda.";
  }
  async function onSignup(ev) {
    ev.preventDefault();
    if (!sb) return;
    var msg = $("#reg-msg");
    var nama = $("#reg-nama").value.trim().replace(/\s+/g, " ");
    var gang = $("#reg-gang").value.trim().replace(/\s+/g, " ");
    var rumah = $("#reg-rumah").value.trim().replace(/\s+/g, " ");
    var kk4 = digits($("#reg-kk4").value);
    var email = $("#reg-email").value.trim();
    var pass = $("#reg-pass").value;

    if (nama.length < 3) { msg.textContent = "Isi nama lengkap (Suami / Istri sesuai KK)."; $("#reg-nama").focus(); return; }
    if (!gang) { msg.textContent = "Isi nama gang."; $("#reg-gang").focus(); return; }
    if (!rumah) { msg.textContent = "Isi nomor rumah."; $("#reg-rumah").focus(); return; }
    if (kk4.length !== 4) { msg.textContent = "Isi tepat 4 digit terakhir Nomor KK."; $("#reg-kk4").focus(); return; }
    if (!email || email.indexOf("@") < 1) { msg.textContent = "Isi alamat email yang valid."; $("#reg-email").focus(); return; }
    if (pass.length < 6) { msg.textContent = "Kata sandi minimal 6 karakter."; $("#reg-pass").focus(); return; }

    var btn = $("#reg-submit");
    btn.disabled = true; btn.textContent = "Mendaftar..."; msg.textContent = "";
    try {
      var res = await sb.auth.signUp({
        email: email,
        password: pass,
        options: { data: { nama_kepala: nama, gang: gang, no_rumah: rumah } }
      });
      if (res.error) throw res.error;
      if (res.data && res.data.session) {
        var ver = await sb.rpc("daftar_verifikasi_warga", {
          p_nama_kepala: nama, p_gang: gang, p_no_rumah: rumah, p_kk_last4: kk4
        });
        var st = ver && ver.data && ver.data.status;
        $("#signupForm").reset();
        $("#loginPanel").hidden = true;
        flashTemp(st === "terverifikasi"
          ? "Akun berhasil didaftarkan & terverifikasi sebagai warga RT 007."
          : "Akun terdaftar dan sedang menunggu verifikasi pengurus/PIC.", "ok");
      } else {
        try { localStorage.setItem("wargaseven_pending_verif", JSON.stringify({ nama: nama, gang: gang, rumah: rumah, kk4: kk4 })); } catch (e0) { /* abaikan */ }
        $("#signupForm").reset();
        msg.textContent = "Pendaftaran berhasil! Cek kotak masuk email Anda untuk konfirmasi sebelum Sign In.";
      }
    } catch (e) {
      var em = e && e.message ? String(e.message) : "";
      msg.textContent = /already registered/i.test(em)
        ? "Email ini sudah terdaftar. Silakan masuk lewat tab Sign In."
        : ("Gagal mendaftar: " + (em || "periksa koneksi internet."));
    } finally {
      btn.disabled = false;
      btn.textContent = "Daftar Akun Warga";
    }
  }
  async function onLogout() { await sb.auth.signOut(); resetForm(false); }

  // ---------- form transaksi ----------
  function currentJenis() {
    var r = document.querySelector('input[name="jenis"]:checked');
    return r ? r.value : "masuk";
  }
  function syncJenisLabels() {
    var masuk = currentJenis() === "masuk";
    $("#l-pihak").textContent = masuk ? "Sumber dana" : "Tujuan dana";
    $("#f-pihak").placeholder = masuk ? "Contoh: Iuran warga Blok A" : "Contoh: Petugas kebersihan";
    renderPihakList();
  }
  function resetForm(keepDate) {
    var date = keepDate ? $("#f-tanggal").value : todayISO();
    $("#form").reset();
    $("#f-tanggal").value = date || todayISO();
    state.editing = null;
    $("#form-title").textContent = "Catat transaksi";
    $("#f-submit").textContent = "Simpan transaksi";
    $("#f-cancel").hidden = true;
    $("#bukti-note").hidden = true;
    syncJenisLabels();
  }
  function startEdit(t) {
    state.editing = t;
    state.confirmDel = null;
    document.getElementById(t.jenis === "masuk" ? "jenis-masuk" : "jenis-keluar").checked = true;
    $("#f-tanggal").value = t.tanggal;
    $("#f-pihak").value = t.pihak || "";
    $("#f-nominal").value = fmtInput(t.nominal);
    $("#f-ket").value = t.keterangan || "";
    $("#f-bukti").value = "";
    var note = $("#bukti-note");
    note.textContent = t.bukti_path ? "Bukti saat ini: " + (t.bukti_nama || "terlampir") + ". Pilih file baru untuk menggantinya." : "Transaksi ini belum punya bukti.";
    note.hidden = false;
    $("#form-title").textContent = "Ubah transaksi";
    $("#f-submit").textContent = "Simpan perubahan";
    $("#f-cancel").hidden = false;
    $("#f-msg").textContent = "";
    syncJenisLabels();
    renderAll();
    $("#adminPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  var EXT_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };
  var OK_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
  var TYPE_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
  function fileType(f) {
    if (OK_TYPES.indexOf(f.type) >= 0) return f.type;
    var m = /\.([a-z0-9]+)$/i.exec(f.name || "");
    return m ? EXT_TYPES[m[1].toLowerCase()] || null : null;
  }
  async function loadImageForCanvas(file) {
    if (window.createImageBitmap) {
      try {
        return await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch (e1) {
        try {
          return await createImageBitmap(file);
        } catch (e2) { /* lanjut ke Image fallback */ }
      }
    }
    return await new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("Gagal memuat gambar.")); };
      img.src = url;
    });
  }
  async function canvasToCompressedBlob(cv, mime, quality) {
    return await new Promise(function (res) {
      if (!cv.toBlob) { res(null); return; }
      cv.toBlob(function (b) { res(b); }, mime, quality);
    });
  }
  async function compressCanvas(cv, origSize, targetBytes) {
    var mimes = ["image/webp", "image/jpeg"];
    var qualities = targetBytes ? [0.80, 0.72, 0.62, 0.52, 0.42] : [0.86, 0.80, 0.75];
    var best = null;
    var limit = targetBytes || origSize;
    for (var i = 0; i < mimes.length; i++) {
      var mime = mimes[i];
      for (var j = 0; j < qualities.length; j++) {
        var blob = await canvasToCompressedBlob(cv, mime, qualities[j]);
        if (!blob || blob.type !== mime) break;
        if (!best || blob.size < best.blob.size) best = { blob: blob, type: mime };
        if (!limit || blob.size <= limit) return { blob: blob, type: mime };
      }
      if (best) return best;
    }
    return null;
  }
  async function prepareFile(file, type, opts) {
    if (type.indexOf("image/") !== 0) return { blob: file, type: type };
    var src = null;
    try {
      src = await loadImageForCanvas(file);
      var w = src.naturalWidth || src.width;
      var h = src.naturalHeight || src.height;
      if (!w || !h) throw new Error("Dimensi gambar tidak valid.");
      var max = (opts && opts.max) ? opts.max : 1920, scale = Math.min(1, max / Math.max(w, h));
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(w * scale));
      cv.height = Math.max(1, Math.round(h * scale));
      var ctx = cv.getContext("2d");
      if (!ctx) throw new Error("Canvas tidak tersedia.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, 0, 0, cv.width, cv.height);
      var out = await compressCanvas(cv, file.size, opts && opts.targetBytes);
      if (!out) throw new Error("Kompresi gambar gagal.");
      return out;
    } catch (e) {
      throw { code: "COMPRESS_ERROR", message: "Gambar gagal dikompres sebelum disimpan. Pastikan file gambar tidak rusak lalu coba lagi." };
    } finally {
      if (src && typeof src.close === "function") src.close();
    }
  }
  function errText(e, fallback) {
    var code = e && (e.code || e.statusCode || e.status);
    var m = e && e.message ? String(e.message).toLowerCase() : "";
    if (String(code) === "COMPRESS_ERROR") return e.message || "Gambar gagal dikompres sebelum disimpan.";
    if (String(code) === "23505") return "Data ini sudah ada (nomor yang sama sudah terdaftar).";
    if (String(code) === "42501" || String(code) === "403" || m.indexOf("row-level security") >= 0 || m.indexOf("not allowed") >= 0) {
      return "Anda tidak punya izin menyimpan data. Masuk dengan akun pengurus.";
    }
    if (m.indexOf("exceeded") >= 0 || String(code) === "413") return "File terlalu besar. Batasnya 10 MB.";
    if (m.indexOf("mime") >= 0) return "Format file tidak didukung. Gunakan JPG, PNG, WebP, atau PDF.";
    return fallback;
  }
  async function onSubmit(ev) {
    ev.preventDefault();
    if (state.saving || !sb || !state.admin) return;
    var msg = $("#f-msg");
    var tanggal = $("#f-tanggal").value;
    var pihak = $("#f-pihak").value.trim();
    var nominal = Number(digits($("#f-nominal").value));
    var jenis = currentJenis();
    if (!tanggal) { msg.textContent = "Isi tanggal transaksi."; return; }
    if (!pihak) { msg.textContent = jenis === "masuk" ? "Isi sumber dana." : "Isi tujuan dana."; return; }
    if (!nominal) { msg.textContent = "Isi nominal lebih dari nol."; return; }
    var file = $("#f-bukti").files[0];
    var type = null;
    if (file) {
      type = fileType(file);
      if (!type) { msg.textContent = "Format file tidak didukung. Gunakan JPG, PNG, WebP, atau PDF. Foto HEIC dari iPhone perlu diubah ke JPG."; return; }
    }
    state.saving = true;
    var btn = $("#f-submit");
    btn.disabled = true;
    btn.textContent = "Menyimpan...";
    msg.textContent = "";
    var uploadedPath = null;
    try {
      var ed = state.editing;
      var bukti = ed ? { bukti_path: ed.bukti_path || null, bukti_tipe: ed.bukti_tipe || null, bukti_nama: ed.bukti_nama || null }
                     : { bukti_path: null, bukti_tipe: null, bukti_nama: null };
      var oldPath = null;
      if (file) {
        var prep = await prepareFile(file, type);
        uploadedPath = (window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)) + "." + TYPE_EXT[prep.type];
        var up = await sb.storage.from(BUCKET).upload(uploadedPath, prep.blob, { contentType: prep.type, upsert: false });
        if (up.error) throw up.error;
        oldPath = ed && ed.bukti_path ? ed.bukti_path : null;
        bukti = { bukti_path: uploadedPath, bukti_tipe: prep.type, bukti_nama: file.name };
      }
      var row = Object.assign({ tanggal: tanggal, jenis: jenis, pihak: pihak, nominal: nominal, keterangan: $("#f-ket").value.trim() }, bukti);
      var r;
      if (ed) r = await sb.from("transaksi").update(row).eq("id", ed.id).select();
      else r = await sb.from("transaksi").insert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (oldPath) sb.storage.from(BUCKET).remove([oldPath]);
      state.period = tanggal.slice(0, 7);
      state.periodChosen = true;
      var wasEdit = !!ed;
      resetForm(true);
      msg.textContent = wasEdit ? "Perubahan tersimpan." : "Transaksi tersimpan.";
      await loadAll();
    } catch (e) {
      if (uploadedPath) sb.storage.from(BUCKET).remove([uploadedPath]);
      msg.textContent = errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.saving = false;
      btn.disabled = false;
      btn.textContent = state.editing ? "Simpan perubahan" : "Simpan transaksi";
    }
  }
  async function doDelete(t) {
    try {
      var r = await sb.from("transaksi").delete().eq("id", t.id).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (t.bukti_path) sb.storage.from(BUCKET).remove([t.bukti_path]);
      state.confirmDel = null;
      if (state.editing && state.editing.id === t.id) resetForm(false);
      flashTemp("Transaksi dihapus.", "ok");
      await loadAll();
    } catch (e) {
      flash(errText(e, "Gagal menghapus. Coba lagi."), "err");
    }
  }
  async function saveConfig() {
    var msg = $("#c-msg");
    try {
      var r = await sb.from("pengaturan").update({
        nama_rt: $("#c-nama").value.trim(),
        saldo_awal: Number(digits($("#c-saldo").value)) || 0
      }).eq("id", 1).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      msg.textContent = "Pengaturan tersimpan.";
      await loadAll();
    } catch (e) {
      msg.textContent = errText(e, "Gagal menyimpan pengaturan.");
    }
  }

  // ---------- unduhan keuangan ----------
  function fileStem() {
    var nama = (state.cfg.namaRT || "rt").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "rt";
    return "laporan-keuangan-" + nama + "-" + (state.period === ALL ? "semua-periode" : state.period);
  }
  function downloadBlob(blob, name) {
    var a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csvCell(v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }
  function pdfFooter(doc) {
    var pages = doc.getNumberOfPages();
    var w = doc.internal.pageSize.getWidth(), ht = doc.internal.pageSize.getHeight();
    doc.setFontSize(8);
    for (var i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.text("Halaman " + i + " dari " + pages, w - 40, ht - 24, { align: "right" });
    }
  }
  function exportPdf() {
    if (!(window.jspdf && window.jspdf.jsPDF)) return;
    var c = compute(state.period);
    var doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    var nama = state.cfg.namaRT || "RT 007/016";
    doc.setFont("helvetica", "bold"); doc.setFontSize(16);
    doc.text("Laporan Keuangan " + nama, 40, 50);
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    doc.text("Periode: " + monthLabel(state.period), 40, 68);
    doc.text("Dicetak: " + new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }), 40, 82);
    doc.autoTable({
      startY: 98, margin: { left: 40, right: 40 }, tableWidth: 280, theme: "grid",
      head: [["Ringkasan", "Jumlah"]],
      body: [["Saldo awal", rp(c.opening)], ["Total pemasukan", rp(c.masuk)], ["Total pengeluaran", rp(c.keluar)], ["Saldo akhir", rp(c.closing)]],
      styles: { fontSize: 9 }, headStyles: { fillColor: [217, 80, 10] }, columnStyles: { 1: { halign: "right" } }
    });
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 20, margin: { left: 40, right: 40 }, theme: "grid",
      head: [["Tanggal", "Keterangan", "Sumber / tujuan", "Masuk", "Keluar", "Saldo", "Bukti"]],
      body: c.rows.map(function (t) {
        return [dateLabel(t.tanggal), t.keterangan || "-", t.pihak || "-",
          t.jenis === "masuk" ? rp(t.nominal) : "", t.jenis === "keluar" ? rp(t.nominal) : "", rp(t.saldo), t.bukti_path ? "Ada" : "-"];
      }),
      foot: [["", "", "Total", rp(c.masuk), rp(c.keluar), "", ""]], showFoot: "lastPage",
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [217, 80, 10] }, footStyles: { fillColor: [235, 232, 222], textColor: 20, fontStyle: "bold" },
      columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "center", cellWidth: 36 } }
    });
    pdfFooter(doc);
    doc.save(fileStem() + ".pdf");
  }
  function exportCsv() {
    var c = compute(state.period);
    var lines = [["Tanggal", "Jenis", "Sumber/Tujuan dana", "Keterangan", "Masuk", "Keluar", "Saldo", "Bukti"].map(csvCell).join(",")];
    c.rows.forEach(function (t) {
      lines.push([t.tanggal, t.jenis === "masuk" ? "Pemasukan" : "Pengeluaran", t.pihak, t.keterangan,
        t.jenis === "masuk" ? t.nominal : "", t.jenis === "keluar" ? t.nominal : "", t.saldo, t.bukti_path ? "Ada" : ""].map(csvCell).join(","));
    });
    downloadBlob(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), fileStem() + ".csv");
  }

  // ---------- tab ----------
  var TABS = [
    { id: "beranda", label: "Beranda" },
    { id: "laporan", label: "Pelaporan & Pengajuan" },
    { id: "program", label: "Program RT" },
    { id: "ronda", label: "Ronda" },
    { id: "info", label: "Kontak Penting" },
    { id: "keuangan", label: "Keuangan" },
    { id: "inventaris", label: "Inventaris" },
    { id: "galeri", label: "Galeri" },
    { id: "toko", label: "Toko UMKM" },
    { id: "profil", label: "Profil Saya", auth: true },
    { id: "warga", label: "Data Warga", staff: true },
    { id: "gang", label: "Warga Gang", ronda: true },
    { id: "atur", label: "Atur Ronda", ronda: true },
    { id: "iklan", label: "Iklan", admin: true },
    { id: "pengurus", label: "Pengurus", admin: true }
  ];
  function canAturRonda() { return state.admin || state.role === "pic"; }
  function tabsFor() { return TABS.filter(function (t) { return (!t.auth || state.signedIn) && (!t.admin || state.admin) && (!t.staff || state.staff) && (!t.ronda || canAturRonda()); }); }
  function activeTab() {
    var t = (location.hash || "").slice(1);
    return tabsFor().some(function (x) { return x.id === t; }) ? t : "beranda";
  }
  var TICO = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">' + d + '</svg>'; };
  var TAB_ICONS = {
    beranda: TICO('<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>'),
    laporan: TICO('<path d="M9 4h6l1 2h3v14H5V6h3z"/><path d="M12 10v4"/><path d="M12 17h.01"/>'),
    program: TICO('<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/>'),
    ronda: TICO('<path d="M12 3 5 6v5.5c0 4.2 2.8 7.6 7 9 4.2-1.4 7-4.8 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
    info: TICO('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
    keuangan: TICO('<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11"/><path d="M16 13.5h.01"/>'),
    warga: TICO('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6"/><path d="M17.5 14.7c2.2.5 3.5 2.3 3.5 5.3"/>'),
    gang: TICO('<path d="M3 10.5 12 4l9 6.5"/><path d="M5 10v9h5v-5h4v5h5v-9"/><path d="M17 4.5v3"/>'),
    inventaris: TICO('<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5"/><path d="M12 12v9"/>'),
    galeri: TICO('<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-4.5 4.5-2.5-2.5L3 18.5"/>'),
    toko: TICO('<path d="M3 9l1.5-4.5h15L21 9"/><path d="M4.5 9v10.5h15V9"/><path d="M9.5 19.5v-5h5v5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>'),
    atur: TICO('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M8 14h3M13 14h3M8 17h3"/>'),
    iklan: TICO('<path d="M3 11v2a1 1 0 0 0 1 1h3l8 4.5V5.5L7 10H4a1 1 0 0 0-1 1z"/><path d="M19 9a4 4 0 0 1 0 6"/>'),
    profil: TICO('<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>'),
    pengurus: TICO('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/><path d="m16.5 3.5.7 1.4 1.5.2-1.1 1.1.3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1.1 1.5-.2z" fill="currentColor" stroke="none"/>')
  };
  function openMobNav() {
    $("#nav-drawer").classList.add("open");
    $("#nav-backdrop").hidden = false;
    $("#btn-menu").setAttribute("aria-expanded", "true");
  }
  function closeMobNav() {
    $("#nav-drawer").classList.remove("open");
    $("#nav-backdrop").hidden = true;
    $("#btn-menu").setAttribute("aria-expanded", "false");
  }
  var openNavGroup = null;
  function closeNavDrops() {
    openNavGroup = null;
    Array.prototype.forEach.call(document.querySelectorAll(".nav-group.open"), function (el) {
      el.classList.remove("open");
      var btn = el.querySelector(".nav-drop-btn");
      if (btn) btn.setAttribute("aria-expanded", "false");
    });
  }
  function goTab(id) {
    closeNavDrops();
    closeMobNav();
    if (id === "atur" && !pDirty() && !state.pLoading) state.pLoadedKey = null;
    if (location.hash === "#" + id) renderAll(); else location.hash = id;
  }
  var NAV_GROUPS = [
    { id: "beranda", label: "Beranda", icon: "beranda", direct: "beranda" },
    { id: "grp-data", label: "Data RT", icon: "keuangan", items: ["keuangan", "program", "laporan"] },
    { id: "grp-info", label: "Informasi", icon: "info", items: ["ronda", "info", "inventaris", "galeri"] },
    { id: "toko", label: "Toko UMKM", icon: "toko", direct: "toko" },
    { id: "profil", label: "Profil Saya", icon: "profil", direct: "profil" },
    { id: "grp-admin", label: "Menu Pengurus", icon: "pengurus", items: ["warga", "gang", "atur", "iklan", "pengurus"] }
  ];
  function renderTabs(cur) {
    var nav = $("#tabs");
    nav.textContent = "";
    nav.classList.remove("two-rows");
    var list = tabsFor();
    var byId = {};
    list.forEach(function (t) { byId[t.id] = t; });
    var curObj = byId[cur] || list[0];
    if ($("#mob-cur") && curObj) $("#mob-cur").textContent = curObj.label;

    NAV_GROUPS.forEach(function (grp) {
      if (grp.direct) {
        var dt = byId[grp.direct];
        if (!dt) return;
        var ico = h("span", { class: "tico", "aria-hidden": "true" });
        ico.innerHTML = TAB_ICONS[dt.id] || "";
        nav.append(h("button", {
          type: "button", class: "tab", role: "tab", "aria-selected": String(dt.id === cur),
          onclick: function () { goTab(dt.id); }
        }, ico, h("span", { class: "tlabel" }, dt.label)));
        return;
      }
      var kids = grp.items.map(function (id) { return byId[id]; }).filter(Boolean);
      if (!kids.length) return;
      var hasActive = kids.some(function (k) { return k.id === cur; });
      var isOpen = openNavGroup === grp.id;
      var gIco = h("span", { class: "tico", "aria-hidden": "true" });
      gIco.innerHTML = TAB_ICONS[grp.icon] || "";
      var caret = h("span", { class: "nav-caret", "aria-hidden": "true" });
      caret.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';

      var wrap = h("div", { class: "nav-group" + (isOpen ? " open" : "") });
      var btn = h("button", {
        type: "button",
        class: "tab nav-drop-btn",
        "aria-expanded": String(isOpen),
        "aria-selected": String(hasActive),
        onclick: function (ev) {
          ev.stopPropagation();
          var next = wrap.classList.contains("open") ? null : grp.id;
          closeNavDrops();
          if (next) {
            openNavGroup = next;
            wrap.classList.add("open");
            btn.setAttribute("aria-expanded", "true");
          }
        }
      }, gIco, h("span", { class: "tlabel" }, grp.label), caret);

      var menu = h("div", { class: "nav-drop-menu", role: "menu" });
      kids.forEach(function (k) {
        var kIco = h("span", { class: "tico", "aria-hidden": "true" });
        kIco.innerHTML = TAB_ICONS[k.id] || "";
        menu.append(h("button", {
          type: "button",
          class: "nav-sub" + (k.id === cur ? " active" : ""),
          role: "menuitem",
          onclick: function () { goTab(k.id); }
        }, kIco, h("span", {}, k.label)));
      });
      wrap.append(btn, menu);
      nav.append(wrap);
    });
  }
  function renderAll() {
    var cur = activeTab();
    renderTabs(cur);
    trackTabView(cur);
    adReset();
    TABS.forEach(function (t) { $("#tab-" + t.id).hidden = t.id !== cur; });
    renderPinned();
    if (cur === "keuangan") renderFinance();
    else if (cur === "warga") renderWarga();
    else if (cur === "gang") renderWargaGang();
    else if (cur === "pengurus") renderPengurus();
    else if (cur === "laporan") renderLaporan();
    else if (cur === "program") renderProgram();
    else if (cur === "ronda") renderRonda();
    else if (cur === "inventaris") renderInventaris();
    else if (cur === "galeri") renderGaleri();
    else if (cur === "toko") renderToko();
    else if (cur === "profil") renderProfil();
    else if (cur === "atur") renderAtur();
    else if (cur === "iklan") renderIklanAdmin();
    else if (cur === "info") { renderInfo(); renderInfoAds(); }
    else { renderBerita(); renderPengAdmin(); }
  }

  // ======================================================================
  // BERITA (Beranda)
  // ======================================================================
  var FOTO_DIR = "berita/";
  var LONG_CHARS = 420;

  async function fetchBerita() {
    var out = [], from = 0, size = 1000;
    for (;;) {
      var r = await sb.from("berita").select("*")
        .order("tanggal", { ascending: false }).order("created_at", { ascending: false })
        .range(from, from + size - 1);
      if (r.error) throw r.error;
      out = out.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return out;
  }
  async function loadBerita() {
    if (!sb) return;
    try {
      state.berita = await fetchBerita();
      state.bError = null;
      loadBeritaLikes();
    } catch (e) {
      console.error("Gagal memuat berita:", e);
      state.bError = e || {};
    }
    state.bLoaded = true;
    renderAll();
  }
  function bErrText(e) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205") return "Tabel berita belum dibuat. Jalankan supabase-berita.sql di SQL Editor Supabase.";
    if (c === "42501") return "Izin akses tabel berita belum diberikan. Jalankan supabase-berita.sql di SQL Editor Supabase.";
    return "Berita belum bisa dimuat. " + (e && e.message ? "[" + (c ? c + ": " : "") + e.message + "]" : "Periksa koneksi internet.");
  }

  function openPhoto(b, opener) {
    state.opener = opener || null;
    var url = proofUrl(b.foto_path);
    $("#proof").setAttribute("aria-label", "Foto berita");
    $("#proof-img").src = url;
    $("#proof-img").alt = "Foto: " + b.judul;
    $("#proof-open").href = url;
    $("#proof-cap").textContent = b.judul;
    $("#proof").hidden = false;
    $("#proof-x").focus();
  }

  // ---------- bagikan ke WhatsApp ----------
  // Memakai tautan resmi wa.me: tidak butuh server, dan pengguna sendiri yang memilih
  // grup atau kontak tujuan di WhatsApp. Tidak ada data yang dikirim ke pihak lain.
  function portalUrl() { return window.location.origin + window.location.pathname + "#beranda"; }
  function waClean(t) { return String(t || "").replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim(); }
  function waCut(t, max) {
    t = String(t || "").replace(/\r\n/g, "\n").trim();
    if (t.length <= max) return t;
    var c = t.slice(0, max), i = c.lastIndexOf(" ");
    return (i > max * 0.6 ? c.slice(0, i) : c).trim() + "...";
  }
  function waShareLink(text, label) {
    var a = h("a", {
      class: "iconbtn wa mini share", href: "https://wa.me/?text=" + encodeURIComponent(text),
      target: "_blank", rel: "noopener", "aria-label": label, title: "Bagikan ke WhatsApp"
    });
    var s = h("span", { class: "ico", "aria-hidden": "true" });
    s.innerHTML = ICON_WA;
    a.append(s);
    return a;
  }
  function beritaShareText(b) {
    var parts = ["*" + waClean(b.judul) + "*", longDate(b.tanggal)];
    if (b.isi) parts.push("", waCut(b.isi, 400));
    parts.push("", "Selengkapnya di Portal Data Warga 007/016:", portalUrl());
    return parts.join("\n");
  }
  function pengShareText(p) {
    var parts = ["*PENGUMUMAN: " + waClean(p.judul) + "*"];
    if (p.acara_tanggal) parts.push("Tanggal: " + longDate(p.acara_tanggal));
    if (p.acara_jam) parts.push("Jam: " + waClean(p.acara_jam));
    if (p.tempat) parts.push("Tempat: " + waClean(p.tempat));
    if (p.isi) parts.push("", waCut(p.isi, 400));
    parts.push("", "Info lengkap di Portal Data Warga 007/016:", portalUrl());
    return parts.join("\n");
  }

  var BERITA_TAGS = [
    ["penting", "Penting"],
    ["informasi", "Informasi"],
    ["keamanan", "Keamanan"],
    ["sosial", "Sosial"],
    ["olahraga", "Olahraga"],
    ["catatan", "Catatan"]
  ];
  state.bTag = "all";
  function parseBeritaTag(judul) {
    var s = String(judul || "").trim();
    var m = /^\[([^\]]+)\]\s*(.*)$/.exec(s);
    if (!m) return { tags: [], labels: [], title: s };
    var parts = m[1].split(",").map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    var valid = [], labels = [];
    parts.forEach(function (id) {
      var found = BERITA_TAGS.filter(function (x) { return x[0] === id; })[0];
      if (found && valid.indexOf(found[0]) < 0) {
        valid.push(found[0]);
        labels.push(found[1]);
      }
    });
    if (!valid.length) return { tags: [], labels: [], title: s };
    return { tags: valid, labels: labels, title: m[2] || s };
  }
  function renderBeritaTags(all) {
    var bar = $("#b-tag-bar");
    if (!bar) return;
    bar.textContent = "";
    if (!all.length) { bar.hidden = true; return; }
    bar.hidden = false;
    var counts = { all: all.length };
    BERITA_TAGS.forEach(function (t) { counts[t[0]] = 0; });
    all.forEach(function (b) {
      parseBeritaTag(b.judul).tags.forEach(function (tg) {
        if (tg in counts) counts[tg]++;
      });
    });
    var listEl = h("div", { class: "b-tag-list", role: "group", "aria-label": "Filter tag berita" });
    [["all", "Semua"]].concat(BERITA_TAGS).forEach(function (t) {
      listEl.append(h("button", {
        type: "button",
        class: "b-tag-btn",
        "aria-pressed": String(state.bTag === t[0]),
        onclick: function () { state.bTag = t[0]; state.bLimit = 8; renderBerita(); }
      }, h("span", {}, t[1]), h("span", { class: "b-tag-cnt" }, String(counts[t[0]]))));
    });
    bar.append(h("p", { class: "b-side-title" }, "Tag Berita"), listEl);
  }
  // ---------- like berita (semua warga, termasuk anonim) ----------
  state.bLikes = {};
  state.bLiked = {};
  function getLikerId() {
    try {
      var id = localStorage.getItem("wargaseven_liker_id");
      if (!id) { id = "w_" + newId(); localStorage.setItem("wargaseven_liker_id", id); }
      return id;
    } catch (e) { return "w_anon"; }
  }
  function loadLocalLiked() {
    try { return JSON.parse(localStorage.getItem("wargaseven_liked") || "{}") || {}; } catch (e) { return {}; }
  }
  function saveLocalLiked(map) {
    try { localStorage.setItem("wargaseven_liked", JSON.stringify(map)); } catch (e) { /* abaikan */ }
  }
  async function loadBeritaLikes() {
    if (!sb) return;
    try {
      var rows = await fetchRows("berita_likes", function (q) { return q; });
      var me = getLikerId(), cnt = {}, liked = {};
      rows.forEach(function (r) {
        cnt[r.berita_id] = (cnt[r.berita_id] || 0) + 1;
        if (r.liker_id === me) liked[r.berita_id] = true;
      });
      state.bLikes = cnt;
      state.bLiked = liked;
      saveLocalLiked(liked);
      if (activeTab() === "beranda") renderBerita();
    } catch (e) {
      state.bLiked = loadLocalLiked();
    }
  }
  async function toggleBeritaLike(b) {
    var id = b.id;
    var wasLiked = !!state.bLiked[id];
    state.bLiked[id] = !wasLiked;
    state.bLikes[id] = Math.max(0, (state.bLikes[id] || (wasLiked ? 1 : 0)) + (wasLiked ? -1 : 1));
    saveLocalLiked(state.bLiked);
    renderBerita();
    if (!sb) return;
    try {
      var me = getLikerId();
      if (wasLiked) await sb.from("berita_likes").delete().eq("berita_id", id).eq("liker_id", me);
      else await sb.from("berita_likes").upsert({ berita_id: id, liker_id: me }, { onConflict: "berita_id,liker_id" });
    } catch (e) { /* fallback lokal tetap tersimpan */ }
  }
  function authorAvatar(b) {
    var lbl = String(b.oleh_label || "").toLowerCase();
    if (lbl.indexOf("wakil") >= 0) return "assets/gang/wakil.png";
    if (lbl.indexOf("ketua") >= 0) return "assets/gang/ketua.png";
    if (lbl.indexOf("pic") >= 0) return gangIcon(lbl) || "logo.png";
    return "logo.png";
  }
  var ICO_THUMB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
  var ICO_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';

  // Ketua dan Wakil boleh mengubah semua berita; PIC hanya berita miliknya sendiri.
  function canEditBerita(b) {
    return state.admin || (state.staff && !!b.oleh_email && b.oleh_email === String(state.email || "").toLowerCase());
  }
  function postEl(b) {
    var isi = b.isi || "";
    var isLong = isi.length > LONG_CHARS || isi.split("\n").length > 8;
    var open = !!state.bOpen[b.id];
    var editing = state.bEdit && state.bEdit.id === b.id;
    var pt = parseBeritaTag(b.judul);

    var head = h("div", { class: "fb-head" },
      h("img", { src: authorAvatar(b), alt: "", class: "fb-avatar", loading: "lazy" }),
      h("div", { class: "fb-meta" },
        h("span", { class: "fb-author" }, b.oleh_label || "Pengurus RT 007"),
        h("div", { class: "fb-sub" },
          h("span", {}, longDate(b.tanggal)),
          pt.labels.map(function (lbl) { return h("span", { class: "b-tag-badge" }, lbl); }))));

    var body = h("div", { class: "fb-body" },
      h("h3", {}, pt.title),
      isi ? h("p", { class: "posttext" + (isLong && !open ? " clamp" : "") }, isi) : null);
    if (isLong) {
      body.append(h("button", {
        type: "button", class: "linkbtn more", "aria-expanded": String(open),
        onclick: function () { state.bOpen[b.id] = !open; renderBerita(); }
      }, open ? "Tutup" : "Baca selengkapnya"));
    }

    var media = null;
    if (b.foto_path) {
      media = h("button", {
        type: "button", class: "fb-media", "aria-label": "Perbesar foto: " + b.judul,
        onclick: function (ev) { openPhoto(b, ev.currentTarget); }
      }, h("img", { src: proofUrl(b.foto_path), alt: "", loading: "lazy" }));
    }

    var liked = !!state.bLiked[b.id];
    var likeCnt = state.bLikes[b.id] || (liked ? 1 : 0);
    var thumbIco = h("span", { class: "tico" }); thumbIco.innerHTML = ICO_THUMB;
    var shareIco = h("span", { class: "tico" }); shareIco.innerHTML = ICO_SHARE;
    var likeBtn = h("button", {
      type: "button",
      class: "fb-act-btn" + (liked ? " liked" : ""),
      "aria-pressed": String(liked),
      onclick: function () { toggleBeritaLike(b); }
    }, thumbIco, h("span", {}, "Suka" + (likeCnt ? " (" + likeCnt + ")" : "")));
    var waBtn = h("a", {
      class: "fb-act-btn",
      href: "https://wa.me/?text=" + encodeURIComponent(beritaShareText(b)),
      target: "_blank", rel: "noopener",
      "aria-label": "Bagikan berita ke WhatsApp: " + b.judul
    }, shareIco, h("span", {}, "Bagikan"));

    var actRight = null;
    if (canEditBerita(b)) {
      actRight = h("div", { class: "rowact" });
      if (state.bConfirmDel === b.id) {
        actRight.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { deleteBerita(b); } }, "Ya, hapus"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.bConfirmDel = null; renderBerita(); } }, "Batal"));
      } else {
        actRight.append(
          h("button", { type: "button", class: "btn ghost small", onclick: function () { openBForm(b); } }, "Ubah"),
          h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.bConfirmDel = b.id; renderBerita(); } }, "Hapus"));
      }
    }

    var footer = h("div", { class: "fb-actions" },
      h("div", { class: "fb-act-left" }, likeBtn, waBtn, commentToggleBtn("berita", b.id)),
      actRight);

    var card = h("article", { class: "fb-post" + (editing ? " editing" : "") }, head, body, media, footer, commentsThreadEl("berita", b.id));
    return h("li", { class: "fb-item" }, card);
  }

  function renderBerita() {
    var wrap = $("#b-list");
    wrap.textContent = "";
    var err = $("#b-error");
    $("#btn-badd").hidden = !state.staff;
    if (!state.staff && !$("#bPanel").hidden) { resetBForm(); $("#bPanel").hidden = true; }
    $("#b-more-wrap").hidden = true;
    if (!sb) {
      err.hidden = true;
      if ($("#b-tag-bar")) $("#b-tag-bar").hidden = true;
      wrap.append(h("p", { class: "empty card" }, "Portal belum terhubung ke Supabase. Isi file config.js sesuai panduan di README."));
      return;
    }
    if (state.bError) { if ($("#b-tag-bar")) $("#b-tag-bar").hidden = true; err.textContent = bErrText(state.bError); err.hidden = false; return; }
    err.hidden = true;
    if (!state.bLoaded) { if ($("#b-tag-bar")) $("#b-tag-bar").hidden = true; wrap.append(h("p", { class: "empty card" }, "Memuat berita...")); return; }
    var all = state.berita.filter(function (b) { return b && typeof b.tanggal === "string" && /^\d{4}-\d{2}-\d{2}/.test(b.tanggal); });
    renderBeritaTags(all);
    if (!all.length) {
      wrap.append(h("p", { class: "empty card" }, state.staff
        ? "Belum ada berita. Klik Tulis berita untuk menerbitkan yang pertama."
        : "Belum ada berita."));
      return;
    }
    var shown = state.bTag === "all" ? all : all.filter(function (b) { return parseBeritaTag(b.judul).tags.indexOf(state.bTag) >= 0; });
    if (!shown.length) {
      wrap.append(h("p", { class: "empty card" }, "Belum ada berita dengan tag ini."));
      return;
    }
    var ol = h("ol", { class: "fb-feed-list" });
    var last = "";
    shown.slice(0, state.bLimit).forEach(function (b) {
      var m = b.tanggal.slice(0, 7);
      if (m !== last) { ol.append(h("li", { class: "fb-month" }, monthLabel(m))); last = m; }
      var pe = postEl(b); pe.setAttribute("data-post", "1");
      ol.append(pe);
    });
    adsInTimeline(ol, [].slice.call(ol.querySelectorAll("li[data-post]")));
    wrap.append(ol);
    $("#b-more-wrap").hidden = shown.length <= state.bLimit;
  }

  // ---------- form berita ----------
  var previewUrl = null;
  function setPreview(src) {
    var wrapEl = $("#b-preview-wrap"), img = $("#b-preview");
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    if (!src) { img.removeAttribute("src"); wrapEl.hidden = true; return; }
    img.src = src;
    wrapEl.hidden = false;
  }
  function renderBTagChecks(selected) {
    var box = $("#b-tags");
    if (!box) return;
    box.textContent = "";
    var sel = selected || [];
    BERITA_TAGS.forEach(function (t) {
      var cb = h("input", { type: "checkbox", name: "b-tag-opt", value: t[0] });
      cb.checked = sel.indexOf(t[0]) >= 0;
      box.append(h("label", { class: "b-tag-chk" }, cb, h("span", {}, t[1])));
    });
  }
  function resetBForm() {
    $("#bform").reset();
    renderBTagChecks([]);
    $("#b-tanggal").value = todayISO();
    state.bEdit = null;
    $("#bform-title").textContent = "Tulis berita";
    $("#b-submit").textContent = "Terbitkan";
    $("#b-hapusfoto-wrap").hidden = true;
    $("#b-count").textContent = "0 / 5000";
    setPreview(null);
  }
  function openBForm(b) {
    resetBForm();
    $("#b-msg").textContent = "";
    state.bConfirmDel = null;
    if (b) {
      state.bEdit = b;
      var pt = parseBeritaTag(b.judul);
      $("#bform-title").textContent = "Ubah berita";
      $("#b-submit").textContent = "Simpan perubahan";
      $("#b-judul").value = pt.title || "";
      renderBTagChecks(pt.tags);
      $("#b-tanggal").value = b.tanggal;
      $("#b-isi").value = b.isi || "";
      $("#b-count").textContent = (b.isi || "").length + " / 5000";
      if (b.foto_path) { setPreview(proofUrl(b.foto_path)); $("#b-hapusfoto-wrap").hidden = false; }
    }
    $("#bPanel").hidden = false;
    renderBerita();
    $("#bPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#b-judul").focus();
  }
  function closeBForm() {
    resetBForm();
    $("#bPanel").hidden = true;
    $("#b-msg").textContent = "";
    renderBerita();
  }
  async function onBeritaSubmit(ev) {
    ev.preventDefault();
    if (state.bSaving || !sb || !state.staff) return;
    var msg = $("#b-msg");
    var judul = $("#b-judul").value.trim().replace(/\s+/g, " ");
    var isi = $("#b-isi").value.replace(/\r\n/g, "\n").trim();
    var tanggal = $("#b-tanggal").value;
    if (!judul) { msg.textContent = "Isi judul berita."; return; }
    if (!isi) { msg.textContent = "Isi berita tidak boleh kosong."; return; }
    if (!tanggal) { msg.textContent = "Isi tanggal berita."; return; }
    var file = $("#b-foto").files[0], type = null;
    if (file) {
      type = fileType(file);
      if (!type || type === "application/pdf") { msg.textContent = "Foto harus berformat JPG, PNG, atau WebP. Foto HEIC dari iPhone perlu diubah ke JPG."; return; }
    }
    state.bSaving = true;
    var btn = $("#b-submit");
    btn.disabled = true; btn.textContent = "Menyimpan...";
    msg.textContent = "";
    var uploadedPath = null;
    try {
      var ed = state.bEdit;
      var foto = ed ? { foto_path: ed.foto_path || null, foto_tipe: ed.foto_tipe || null } : { foto_path: null, foto_tipe: null };
      var oldPath = null;
      if (file) {
        var prep = await prepareFile(file, type);
        uploadedPath = FOTO_DIR + (window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)) + "." + TYPE_EXT[prep.type];
        var up = await sb.storage.from(BUCKET).upload(uploadedPath, prep.blob, { contentType: prep.type, upsert: false });
        if (up.error) throw up.error;
        oldPath = ed && ed.foto_path ? ed.foto_path : null;
        foto = { foto_path: uploadedPath, foto_tipe: prep.type };
      } else if (ed && ed.foto_path && $("#b-hapusfoto").checked) {
        oldPath = ed.foto_path;
        foto = { foto_path: null, foto_tipe: null };
      }
      var chosen = [].slice.call(document.querySelectorAll('#b-tags input[name="b-tag-opt"]:checked')).map(function (el) {
        var found = BERITA_TAGS.filter(function (x) { return x[0] === el.value; })[0];
        return found ? found[1] : null;
      }).filter(Boolean);
      var cleanJudul = parseBeritaTag(judul).title;
      var finalJudul = chosen.length ? "[" + chosen.join(", ") + "] " + cleanJudul : cleanJudul;
      if (finalJudul.length > 150) finalJudul = finalJudul.slice(0, 150);
      var row = Object.assign({ tanggal: tanggal, judul: finalJudul, isi: isi }, foto);
      var r = ed ? await sb.from("berita").update(row).eq("id", ed.id).select()
                 : await sb.from("berita").insert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (oldPath) sb.storage.from(BUCKET).remove([oldPath]);
      var wasEdit = !!ed;
      resetBForm();
      $("#bPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan tersimpan." : "Berita diterbitkan.", "ok");
      await loadBerita();
    } catch (e) {
      if (uploadedPath) sb.storage.from(BUCKET).remove([uploadedPath]);
      msg.textContent = errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.bSaving = false;
      btn.disabled = false;
      btn.textContent = state.bEdit ? "Simpan perubahan" : "Terbitkan";
    }
  }
  async function deleteBerita(b) {
    try {
      var r = await sb.from("berita").delete().eq("id", b.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (b.foto_path) sb.storage.from(BUCKET).remove([b.foto_path]);
      state.bConfirmDel = null;
      if (state.bEdit && state.bEdit.id === b.id) closeBForm();
      flashTemp("Berita dihapus.", "ok");
      await loadBerita();
    } catch (e) {
      flash(errText(e, "Gagal menghapus. Coba lagi."), "err");
    }
  }


  // ======================================================================
  // DATA WARGA (hanya pengurus)
  // ======================================================================
  var AGE = [
    { id: "balita", label: "Balita", range: "0-4 th" },
    { id: "anak", label: "Anak", range: "5-12 th" },
    { id: "remaja", label: "Remaja", range: "13-17 th" },
    { id: "dewasa", label: "Dewasa", range: "18-59 th" },
    { id: "lansia", label: "Lansia", range: "60+ th" }
  ];
  function ageInfo(id) { return AGE.filter(function (g) { return g.id === id; })[0]; }
  function ageOf(iso) {
    if (!iso) return null;
    var p = iso.split("-").map(Number), n = new Date();
    var a = n.getFullYear() - p[0];
    var m = n.getMonth() + 1 - p[1];
    if (m < 0 || (m === 0 && n.getDate() < p[2])) a--;
    return a < 0 ? null : a;
  }
  function ageGroup(a) {
    if (a == null) return "x";
    if (a < 5) return "balita";
    if (a <= 12) return "anak";
    if (a <= 17) return "remaja";
    if (a < 60) return "dewasa";
    return "lansia";
  }
  // Samakan huruf besar/kecil nama gang dengan yang sudah ada, supaya
  // "gang mawar" dan "Gang Mawar" tidak dihitung dua gang berbeda.
  function canonGang(v) {
    v = v.trim().replace(/\s+/g, " ");
    var k = v.toLowerCase();
    for (var i = 0; i < state.warga.length; i++) {
      var g = state.warga[i].gang;
      if (g && g.toLowerCase() === k) return g;
    }
    return v;
  }

  async function fetchWarga() {
    var out = [], from = 0, size = 1000;
    for (;;) {
      var r = await sb.from("warga").select("*").order("nama", { ascending: true }).range(from, from + size - 1);
      if (r.error) throw r.error;
      out = out.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return out;
  }
  async function loadWarga() {
    if (!sb || !state.staff) return;
    try {
      state.warga = await fetchWarga();
      state.wError = null;
    } catch (e) {
      console.error("Gagal memuat data warga:", e);
      state.wError = e || {};
    }
    state.wLoaded = true;
    renderAll();
  }
  function clearWarga() {
    state.warga = []; state.wLoaded = false; state.wError = null; state.wEdit = null; state.wConfirmDel = null;
    resetWForm(false);
    $("#wPanel").hidden = true;
    $("#w-table").textContent = "";
    $("#w-agechips").textContent = "";
  }
  function wErrText(e) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42501") return "Izin akses tabel warga belum diberikan. Jalankan supabase-warga.sql di SQL Editor Supabase.";
    if (c === "42P01" || c === "PGRST205") return "Tabel warga belum dibuat. Jalankan supabase-warga.sql di SQL Editor Supabase.";
    return "Data warga belum bisa dimuat. " + (e && e.message ? "[" + (c ? c + ": " : "") + e.message + "]" : "Periksa koneksi internet.");
  }

  function picGang() { return (state.role === "pic" && state.profile && state.profile.gang) ? canonGang(state.profile.gang) : ""; }
  function isPicLocked() { return !!picGang(); }
  function sameGang(a, b) { return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase(); }
  state.iuran = [];
  state.iuranLoaded = false;
  state.iuranError = null;
  state.iuranSaveErr = "";
  state.iuranBulan = monthStart(jakartaToday()).slice(0, 7);
  async function loadIuran() {
    if (!sb || !state.signedIn) { state.iuran = []; state.iuranError = null; return; }
    try {
      var r = await sb.from("iuran_warga").select("*").eq("bulan", state.iuranBulan);
      if (r.error) throw r.error;
      state.iuran = Array.isArray(r.data) ? r.data : [];
      state.iuranLoaded = true;
      state.iuranError = null;
    } catch (e) {
      state.iuran = [];
      state.iuranLoaded = true;
      state.iuranError = e || {};
    }
    if (activeTab() === "gang") renderWargaGang();
    if (activeTab() === "profil") renderProfil();
  }
  async function saveIuranWarga(w, st) {
    if (!sb || !(state.admin || isPicLocked())) return;
    if (isPicLocked() && (!sameGang(w.gang, picGang()) || st === "disetor_rt")) return;
    state.iuranSaveErr = "";
    try {
      var row = {
        bulan: state.iuranBulan,
        warga_id: w.id,
        gang: w.gang || picGang() || "-",
        no_rumah: w.no_rumah || null,
        nama_kepala: w.nama,
        nominal: 65000,
        status: st,
        dicatat_oleh: state.label || state.email,
        updated_at: new Date().toISOString()
      };
      var r = await sb.from("iuran_warga").upsert(row, { onConflict: "bulan,warga_id" }).select();
      if (r.error) throw r.error;
      state.iuran = state.iuran.filter(function (x) { return x.warga_id !== w.id; }).concat(r.data || [row]);
      flashTemp("Status iuran " + w.nama + " tersimpan.", "ok");
    } catch (e) {
      var c = e && e.code;
      state.iuranSaveErr = (c === "42P01" || c === "PGRST205")
        ? "Tabel iuran_warga belum dibuat di Supabase. Jalankan file supabase-iuran-pic.sql di SQL Editor Supabase."
        : errText(e, "Gagal menyimpan iuran. Pastikan supabase-iuran-pic.sql sudah dijalankan.");
      flash(state.iuranSaveErr, "err");
    }
    if (activeTab() === "gang") renderWargaGang();
    if (activeTab() === "profil") renderProfil();
  }
  state.wgGang = "";
  state.wgQ = "";
  state.wgRdKey = null;
  state.wgRdJ = [];
  state.wgRdA = [];
  state.wgRdLoaded = false;
  state.wgRdError = null;
  var wgRondaSeq = 0;
  function iuranForWarga(wId) {
    return (state.iuran || []).filter(function (x) { return x.warga_id === wId; })[0] || null;
  }
  async function loadWargaGangRonda(ym) {
    if (!sb || !canAturRonda()) return;
    var key = (ym || state.iuranBulan) + "-01";
    var my = ++wgRondaSeq;
    state.wgRdLoaded = false;
    state.wgRdError = null;
    try {
      var dates = [1, 2, 3, 4].map(function (k) { return sabtuKe(key, k); });
      var a = await sb.from("ronda_jadwal").select("*").eq("bulan", key);
      if (a.error) throw a.error;
      var b = await sb.from("ronda_absen").select("*").gte("tanggal", dates[0]).lte("tanggal", dates[3]);
      if (b.error) throw b.error;
      if (my !== wgRondaSeq) return;
      state.wgRdKey = key;
      state.wgRdJ = a.data || [];
      state.wgRdA = b.data || [];
      state.wgRdLoaded = true;
    } catch (e) {
      if (my !== wgRondaSeq) return;
      state.wgRdError = e || {};
      state.wgRdLoaded = true;
    }
    if (activeTab() === "gang") renderWargaGang();
  }
  function renderWargaGang() {
    var wrap = $("#wg-table"), err = $("#wg-err");
    if (!wrap) return;
    wrap.textContent = "";
    if (!canAturRonda()) {
      $("#wg-count").textContent = "";
      $("#wg-stats").textContent = "";
      wrap.append(h("p", { class: "empty" }, "Halaman ini hanya untuk pengurus RT / PIC Gang."));
      return;
    }
    if ($("#wg-bulan") && $("#wg-bulan").value !== state.iuranBulan) $("#wg-bulan").value = state.iuranBulan;
    var wantedKey = state.iuranBulan + "-01";
    if (state.wgRdKey !== wantedKey && !state.wgRdError) {
      loadWargaGangRonda(state.iuranBulan);
    }
    var lockG = picGang();
    var gSel = $("#wg-gang");
    if (gSel) {
      var seenG = {};
      state.warga.forEach(function (w) { var k = (w.gang || "").trim(); if (k && !seenG[k.toLowerCase()]) seenG[k.toLowerCase()] = k; });
      var gangs = Object.keys(seenG).map(function (k) { return seenG[k]; }).sort(ncmp);
      var prev = lockG || state.wgGang || "";
      gSel.textContent = "";
      if (!lockG) gSel.append(h("option", { value: "" }, "Semua gang"));
      gangs.forEach(function (g) { gSel.append(h("option", { value: g }, g)); });
      if (lockG && !gangs.some(function (g) { return sameGang(g, lockG); })) gSel.append(h("option", { value: lockG }, lockG));
      gSel.value = lockG ? (gangs.filter(function (g) { return sameGang(g, lockG); })[0] || lockG) : (gangs.indexOf(prev) >= 0 ? prev : "");
      gSel.disabled = !!lockG;
    }
    if (state.wError || state.wgRdError) {
      err.textContent = state.wError ? wErrText(state.wError) : rondaErr(state.wgRdError);
      err.hidden = false;
    } else if (state.iuranError) {
      var ic = state.iuranError.code;
      err.textContent = (ic === "42P01" || ic === "PGRST205")
        ? "Tabel iuran_warga belum dibuat di Supabase. Jalankan file supabase-iuran-pic.sql di SQL Editor Supabase agar status iuran tersimpan permanen."
        : errText(state.iuranError, "Gagal memuat data iuran.");
      err.hidden = false;
    } else if (state.iuranSaveErr || state.rdSaveErr) {
      err.textContent = state.iuranSaveErr || state.rdSaveErr;
      err.hidden = false;
    } else {
      err.hidden = true;
    }
    $("#wg-sub").textContent = (lockG
      ? "Khusus " + lockG + " · Atur status pembayaran iuran dan kehadiran ronda warga gang Anda."
      : "Semua gang · Atur status pembayaran iuran dan kehadiran ronda warga per gang.") + " Perubahan langsung tersimpan otomatis.";
    if (!state.wLoaded) {
      $("#wg-count").textContent = "";
      $("#wg-stats").textContent = "";
      wrap.append(h("p", { class: "empty" }, "Memuat data warga..."));
      return;
    }
    var selGang = lockG || (gSel ? gSel.value : state.wgGang) || "";
    var q = (state.wgQ || "").trim().toLowerCase();
    var list = state.warga.filter(function (w) {
      if (!w.kepala_keluarga) return false;
      if (selGang && !sameGang(w.gang, selGang)) return false;
      if (q && (w.nama + " " + (w.no_rumah || "") + " " + (w.gang || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) {
      return ncmp(a.gang, b.gang) || ncmp(a.no_rumah, b.no_rumah) || ncmp(a.nama, b.nama);
    });

    var jMap = {}, aMap = {};
    (state.wgRdJ || []).forEach(function (j) { jMap[j.warga_id] = j; });
    (state.wgRdA || []).forEach(function (a) { aMap[a.tanggal + "|" + a.warga_id] = a; });

    var belum = 0, diPic = 0, disetor = 0, rTotal = 0, rHadir = 0, rTidak = 0;
    list.forEach(function (w) {
      if (w.kepala_keluarga) {
        var rec = iuranForWarga(w.id);
        var st = rec ? rec.status : "belum";
        if (st === "di_pic") diPic++;
        else if (st === "disetor_rt") disetor++;
        else belum++;
      }
      var rj = jMap[w.id];
      if (rj) {
        rTotal++;
        var tgl = sabtuKe(wantedKey, rj.kelompok);
        var ra = aMap[tgl + "|" + w.id];
        if (ra && ra.status === "hadir") rHadir++;
        else if (ra && ra.status === "tidak") rTidak++;
      }
    });
    $("#wg-stats").textContent = "Iuran (" + monthLabel(wantedKey) + "): Belum bayar " + belum + " KK · Di PIC " + diPic + " KK · Disetor RT " + disetor + " KK   |   Ronda: " + rTotal + " terjadwal · Hadir " + rHadir + " · Tidak ronda " + rTidak;
    var rBox = $("#wg-rekap"), rTbl = $("#wg-rekap-table");
    if (rBox && rTbl) {
      var byGang = {};
      state.warga.forEach(function (w) {
        if (!w.kepala_keluarga) return;
        if (lockG && !sameGang(w.gang, lockG)) return;
        var gName = (w.gang || "Tanpa Gang").trim() || "Tanpa Gang";
        var gk = gName.toLowerCase();
        if (!byGang[gk]) byGang[gk] = { gang: gName, total: 0, belum: 0, diPic: 0, disetor: 0 };
        byGang[gk].total++;
        var rec = iuranForWarga(w.id);
        var st = rec ? rec.status : "belum";
        if (st === "di_pic") byGang[gk].diPic++;
        else if (st === "disetor_rt") byGang[gk].disetor++;
        else byGang[gk].belum++;
      });
      var gRows = Object.keys(byGang).map(function (k) { return byGang[k]; }).sort(function (a, b) { return ncmp(a.gang, b.gang); });
      rTbl.textContent = "";
      if (!gRows.length) {
        rBox.hidden = true;
      } else {
        rBox.hidden = false;
        var tAll = 0, bAll = 0, pAll = 0, sAll = 0;
        var rBody = h("tbody", {});
        gRows.forEach(function (gr) {
          tAll += gr.total; bAll += gr.belum; pAll += gr.diPic; sAll += gr.disetor;
          var pct = gr.total ? Math.round(((gr.diPic + gr.disetor) / gr.total) * 100) : 0;
          var tr = h("tr", { class: "wg-rekap-row" + (sameGang(selGang, gr.gang) ? " active" : ""), style: "cursor:pointer;", onclick: function () {
            if (!lockG) {
              state.wgGang = sameGang(state.wgGang, gr.gang) ? "" : gr.gang;
              renderWargaGang();
            }
          } },
            h("td", {}, h("strong", {}, gr.gang)),
            h("td", {}, String(gr.total) + " KK"),
            h("td", { class: "out" }, String(gr.belum)),
            h("td", {}, String(gr.diPic)),
            h("td", { class: "in" }, String(gr.disetor)),
            h("td", {}, pct + "%"));
          rBody.append(tr);
        });
        if (!lockG && gRows.length > 1) {
          var pctAll = tAll ? Math.round(((pAll + sAll) / tAll) * 100) : 0;
          rBody.append(h("tr", { class: "wg-rekap-total" },
            h("td", {}, h("strong", {}, "Total Semua Gang")),
            h("td", {}, h("strong", {}, tAll + " KK")),
            h("td", { class: "out" }, h("strong", {}, String(bAll))),
            h("td", {}, h("strong", {}, String(pAll))),
            h("td", { class: "in" }, h("strong", {}, String(sAll))),
            h("td", {}, h("strong", {}, pctAll + "%"))));
        }
        rTbl.append(h("table", { class: "wide" },
          h("thead", {}, h("tr", {}, h("th", {}, "Gang"), h("th", {}, "Total KK"), h("th", {}, "Belum bayar"), h("th", {}, "Di PIC"), h("th", {}, "Disetor RT"), h("th", {}, "Lunas"))),
          rBody));
      }
    }
    $("#wg-count").textContent = list.length + " kepala keluarga";
    if (!list.length) {
      wrap.append(h("p", { class: "empty" }, "Tidak ada warga yang cocok dengan filter."));
      return;
    }
    var thead = h("thead", {}, h("tr", {},
      h("th", {}, "Nama"),
      h("th", {}, "Gang / Rumah"),
      h("th", {}, "Status Iuran"),
      h("th", {}, "Kehadiran Ronda")));
    var tbody = h("tbody", {});
    list.forEach(function (w) {
      var tr = h("tr", {});
      tr.append(
        h("td", {}, h("strong", {}, w.nama), h("div", { class: "sub2" }, w.kepala_keluarga ? "Kepala keluarga" : (w.hubungan_keluarga || "Anggota keluarga"))),
        h("td", {}, w.gang || "-", h("div", { class: "sub2" }, w.no_rumah ? "No. " + w.no_rumah : "")));

      if (w.kepala_keluarga) {
        var rec = iuranForWarga(w.id);
        var st = rec ? rec.status : "belum";
        var isel = h("select", { "aria-label": "Status iuran " + w.nama, class: "rsel" },
          h("option", { value: "belum" }, "Belum bayar"),
          h("option", { value: "di_pic" }, "Di PIC"),
          h("option", { value: "disetor_rt", disabled: !state.admin }, "Disetor RT"));
        isel.value = st;
        if (isPicLocked() && st === "disetor_rt") isel.disabled = true;
        isel.addEventListener("change", function () { saveIuranWarga(w, isel.value); });
        tr.append(h("td", {}, isel));
      } else {
        tr.append(h("td", {}, h("span", { class: "muted" }, "-")));
      }

      var rj = jMap[w.id];
      if (!state.wgRdLoaded) {
        tr.append(h("td", {}, h("span", { class: "muted" }, "Memuat...")));
      } else if (!rj) {
        tr.append(h("td", {}, h("span", { class: "muted" }, ikutRonda(w) ? "Belum dijadwalkan" : "Tidak ikut ronda")));
      } else {
        var tgl = sabtuKe(wantedKey, rj.kelompok);
        var ra = aMap[tgl + "|" + w.id];
        var rst = ra ? ra.status : "";
        var rsel = h("select", { "aria-label": "Kehadiran ronda " + w.nama, class: "rsel st-" + (rst || "none") },
          h("option", { value: "" }, "Belum dicatat"),
          RSTAT.map(function (s) { return h("option", { value: s[0] }, s[1]); }));
        rsel.value = rst;
        if (state.rdSaving[tgl + "|" + w.id]) rsel.disabled = true;
        var rowObj = { id: w.id, kelompok: rj.kelompok, tanggal: tgl, nama: w.nama, gang: w.gang, no_rumah: w.no_rumah, status: rst, catatan: ra ? (ra.catatan || "") : "" };
        rsel.addEventListener("change", function () { saveAbsen(rowObj, rsel.value, rowObj.catatan); });
        tr.append(h("td", {}, rsel, h("div", { class: "sub2" }, "Kel. " + rj.kelompok + " · " + longDate(tgl))));
      }
      tbody.append(tr);
    });
    wrap.append(h("table", { class: "wide" }, thead, tbody));
  }
  function filtered() {
    var f = state.wf, q = f.q.trim().toLowerCase();
    var min = f.min === "" ? null : Number(f.min), max = f.max === "" ? null : Number(f.max);
    var lockG = picGang();
    var list = state.warga.filter(function (w) {
      if (lockG && !sameGang(w.gang, lockG)) return false;
      var a = ageOf(w.tanggal_lahir);
      if (q && (w.nama || "").toLowerCase().indexOf(q) < 0 && (w.no_telepon || "").indexOf(q) < 0 &&
          (w.no_kk || "").indexOf(q) < 0 && (w.no_ktp || "").indexOf(q) < 0) return false;
      if (f.umur && ageGroup(a) !== f.umur) return false;
      if (min != null && (a == null || a < min)) return false;
      if (max != null && (a == null || a > max)) return false;
      if (f.gang && (w.gang || "").toLowerCase() !== f.gang) return false;
      if (f.mukim && w.status_mukim !== f.mukim) return false;
      if (f.rumah && w.status_rumah !== f.rumah) return false;
      if (f.ktp && w.domisili_ktp !== f.ktp) return false;
      if (f.ronda === "ya" && !ikutRonda(w)) return false;
      if (f.ronda === "tidak" && ikutRonda(w)) return false;
      return true;
    });
    var s = f.sort;
    list.sort(function (a, b) {
      if (s === "gang") {
        var cmp = ncmp(a.gang, b.gang) || ncmp(a.no_rumah, b.no_rumah);
        if (cmp) return cmp;
        var ka = a.kepala_keluarga ? 0 : 1, kb = b.kepala_keluarga ? 0 : 1;
        if (ka !== kb) return ka - kb;
        var da = a.tanggal_lahir || "9999-99-99", db = b.tanggal_lahir || "9999-99-99";
        return da.localeCompare(db) || ncmp(a.nama, b.nama);
      }
      if (s === "tua" || s === "muda") {
        var x = ageOf(a.tanggal_lahir), y = ageOf(b.tanggal_lahir);
        if (x == null && y == null) return ncmp(a.nama, b.nama);
        if (x == null) return 1;
        if (y == null) return -1;
        return (s === "tua" ? y - x : x - y) || ncmp(a.nama, b.nama);
      }
      return ncmp(a.nama, b.nama);
    });
    return list;
  }

  function renderAgeChips() {
    var box = $("#w-agechips");
    box.textContent = "";
    var count = { balita: 0, anak: 0, remaja: 0, dewasa: 0, lansia: 0 };
    state.warga.forEach(function (w) { var g = ageGroup(ageOf(w.tanggal_lahir)); if (count[g] != null) count[g]++; });
    function chip(id, label, n) {
      box.append(h("button", {
        type: "button", class: "chipbtn", "aria-pressed": String(state.wf.umur === id),
        onclick: function () {
          state.wf.umur = state.wf.umur === id ? "" : id;
          state.wf.min = ""; state.wf.max = ""; $("#wf-min").value = ""; $("#wf-max").value = "";
          state.wLimit = 100;
          renderAgeChips(); renderWargaList();
        }
      }, label, h("span", { class: "n" }, String(n))));
    }
    chip("", "Semua umur", state.warga.length);
    AGE.forEach(function (g) { chip(g.id, g.label + " (" + g.range + ")", count[g.id]); });
  }
  function renderWargaFilters() {
    var seen = {}, opts = [["", "Semua gang"]];
    var lockG = picGang();
    var source = lockG ? state.warga.filter(function (w) { return sameGang(w.gang, lockG); }) : state.warga;
    source.forEach(function (w) { var k = (w.gang || "").toLowerCase(); if (k && !seen[k]) seen[k] = w.gang; });
    var keys = Object.keys(seen).sort(ncmp);
    keys.forEach(function (k) { opts.push([k, seen[k]]); });
    setOptions($("#wf-gang"), opts, true);
    if (lockG) {
      $("#wf-gang").value = lockG.toLowerCase();
      $("#wf-gang").disabled = true;
    } else {
      $("#wf-gang").disabled = false;
    }
    var dl = $("#gang-list");
    dl.textContent = "";
    keys.forEach(function (k) { dl.append(h("option", { value: seen[k] })); });
    state.wf.gang = $("#wf-gang").value;
    renderAgeChips();
  }
  function renderWargaCounts() {
    var n = state.warga.length, mk = state.warga.filter(function (w) { return w.status_mukim === "mukim"; }).length;
    $("#w-summary").textContent = state.wLoaded && !state.wError
      ? "Total " + n + " warga · " + mk + " mukim · " + (n - mk) + " tidak mukim" : "";
  }
  function wRow(w) {
    var a = ageOf(w.tanggal_lahir);
    var ids = [w.no_kk ? "KK " + mask(w.no_kk) : "", w.no_ktp ? "KTP " + mask(w.no_ktp) : ""].filter(Boolean).join(" · ");
    var info = ageInfo(ageGroup(a));
    var tr = h("tr", { class: state.wEdit && state.wEdit.id === w.id ? "editing" : "" },
      h("td", {}, h("strong", {}, w.nama), ids ? h("div", { class: "sub2" }, ids) : null,
        w.oleh_label ? h("div", { class: "sub2" }, "Dicatat oleh " + w.oleh_label) : null),
      h("td", { class: "date" }, a == null ? "-" : a + " th",
        h("div", { class: "sub2" }, (info ? info.label + " · " : "") + (w.tanggal_lahir ? dateLabel(w.tanggal_lahir) : ""))),
      h("td", {}, w.gang || h("span", { class: "muted" }, "-"), w.no_rumah ? h("div", { class: "sub2" }, "No. " + w.no_rumah) : null),
      h("td", {}, h("div", { class: "chips" },
        h("span", { class: "chip" + (w.status_mukim === "mukim" ? "" : " alt") }, w.status_mukim === "mukim" ? "Mukim" : "Tidak mukim"),
        h("span", { class: "chip" + (w.status_rumah === "milik" ? "" : " alt") }, w.status_rumah === "milik" ? "Milik sendiri" : "Sewa"),
        h("span", { class: "chip" + (w.domisili_ktp === "sarimukti" ? "" : " alt") }, w.domisili_ktp === "sarimukti" ? "KTP Sarimukti" : "KTP luar"),
        ikutRonda(w) ? h("span", { class: "chip alt" }, "Ikut ronda") : null,
        w.kepala_keluarga ? h("span", { class: "chip" }, "Kepala keluarga") : null)),
      h("td", {}, w.no_telepon ? h("a", { class: "linkbtn", href: "tel:" + w.no_telepon }, w.no_telepon) : h("span", { class: "muted" }, "-"))
    );
    var act = h("div", { class: "rowact" });
    if (state.wConfirmDel === w.id) {
      act.append(
        h("button", { type: "button", class: "btn danger small", onclick: function () { deleteWarga(w); } }, "Ya, hapus"),
        h("button", { type: "button", class: "btn ghost small", onclick: function () { state.wConfirmDel = null; renderWargaList(); } }, "Batal"));
    } else {
      act.append(
        h("button", { type: "button", class: "btn ghost small", onclick: function () { openWForm(w); } }, "Ubah"),
        state.admin ? h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.wConfirmDel = w.id; renderWargaList(); } }, "Hapus") : null);
    }
    tr.append(h("td", { class: "r" }, act));
    return tr;
  }
  function renderWargaList() {
    var wrap = $("#w-table");
    wrap.textContent = "";
    var err = $("#w-error");
    if (state.wError) { err.textContent = wErrText(state.wError); err.hidden = false; } else err.hidden = true;
    renderWargaCounts();
    if (state.wError) { $("#w-count").textContent = ""; $("#w-more-wrap").hidden = true; return; }
    if (!state.wLoaded) { wrap.append(h("p", { class: "empty" }, "Memuat data warga...")); $("#w-more-wrap").hidden = true; return; }
    var list = filtered();
    $("#w-count").textContent = "Menampilkan " + Math.min(list.length, state.wLimit) + " dari " + list.length + " warga" +
      (list.length !== state.warga.length ? " (difilter dari " + state.warga.length + ")" : "");
    if (!list.length) {
      wrap.append(h("p", { class: "empty" }, state.warga.length ? "Tidak ada warga yang cocok dengan filter." : "Belum ada data warga. Klik Tambah warga untuk mulai."));
      $("#w-more-wrap").hidden = true;
      return;
    }
    var tr = h("tr", {});
    ["Nama", "Umur", "Gang / rumah", "Status", "Telepon", ""].forEach(function (t) { tr.append(h("th", {}, t)); });
    var tbody = h("tbody", {});
    list.slice(0, state.wLimit).forEach(function (w) { tbody.append(wRow(w)); });
    wrap.append(h("table", { class: "wide" }, h("thead", {}, tr), tbody));
    $("#w-more-wrap").hidden = list.length <= state.wLimit;
  }
  function renderWarga() {
    state.wHasRonda = state.warga.length ? ("wajib_ronda" in state.warga[0]) : null;
    state.wHasJk = state.warga.length ? ("jenis_kelamin" in state.warga[0]) : null;
    $("#w-ronda").closest(".field").hidden = state.wHasRonda === false;
    $("#w-jk-field").hidden = state.wHasJk === false;
    $("#w-kk-field").hidden = state.wHasJk === false;
    $("#wf-ronda").closest(".field").hidden = state.wHasRonda === false;
    renderWargaFilters();
    renderWargaList();
  }

  // ---------- form warga ----------
  function normPhone(v) { return String(v || "").replace(/[\s().-]/g, ""); }
  // keepFamily: setelah menyimpan, KK, gang, nomor rumah, dan status tetap terisi
  // karena anggota keluarga berikutnya biasanya sama.
  function resetWForm(keepFamily) {
    var keep = keepFamily ? {
      kk: $("#w-kk").value, gang: $("#w-gang").value, rumah: $("#w-rumah").value,
      mukim: pick("w-mukim"), rst: pick("w-rumah-st"), dom: pick("w-ktp-dom")
    } : null;
    $("#wform").reset();
    if (keep) {
      $("#w-kk").value = keep.kk; $("#w-gang").value = keep.gang; $("#w-rumah").value = keep.rumah;
      setPick("w-mukim", keep.mukim); setPick("w-rumah-st", keep.rst); setPick("w-ktp-dom", keep.dom);
    }
    state.wEdit = null;
    state.wRondaTouched = false;
    syncWajibDefault();
    $("#wform-title").textContent = "Tambah warga";
    $("#w-submit").textContent = "Simpan warga";
  }
  // "Ikut jadwal ronda" hanya untuk warga mukim yang laki-laki dewasa atau kepala keluarga.
  // Bila memenuhi syarat, awalnya tercentang; pengurus bebas mengubahnya.
  function layakRonda(w) {
    if (!w || w.status_mukim !== "mukim") return false;
    if (w.kepala_keluarga) return true;
    var a = ageOf(w.tanggal_lahir);
    return w.jenis_kelamin === "L" && a != null && a >= 18;
  }
  function ikutRonda(w) { return !!w.wajib_ronda && layakRonda(w); }
  function syncWajibDefault() {
    var cb = $("#w-ronda");
    var layak = layakRonda({ status_mukim: pick("w-mukim"), kepala_keluarga: $("#w-kepala").checked, jenis_kelamin: pick("w-jk"), tanggal_lahir: $("#w-lahir").value });
    cb.disabled = !layak;
    if (!layak) cb.checked = false;
    else if (!state.wRondaTouched) cb.checked = true;
  }
  function openWForm(w) {
    resetWForm(false);
    $("#w-msg").textContent = "";
    state.wConfirmDel = null;
    if (w) {
      state.wEdit = w;
      $("#wform-title").textContent = "Ubah data warga";
      $("#w-submit").textContent = "Simpan perubahan";
      $("#w-nama").value = w.nama || "";
      $("#w-kk").value = w.no_kk || "";
      $("#w-ktp").value = w.no_ktp || "";
      $("#w-lahir").value = w.tanggal_lahir || "";
      $("#w-telp").value = w.no_telepon || "";
      $("#w-gang").value = w.gang || "";
      $("#w-rumah").value = w.no_rumah || "";
      setPick("w-mukim", w.status_mukim); setPick("w-rumah-st", w.status_rumah); setPick("w-ktp-dom", w.domisili_ktp);
      setPick("w-jk", w.jenis_kelamin || "");
      $("#w-kepala").checked = !!w.kepala_keluarga;
      state.wRondaTouched = true;
      syncWajibDefault();
      $("#w-ronda").checked = ikutRonda(w);
    } else if (isPicLocked()) {
      // PIC hanya boleh menginput warga di gangnya sendiri.
      $("#w-gang").value = picGang();
    }
    $("#w-gang").readOnly = isPicLocked();
    $("#wPanel").hidden = false;
    renderWargaList();
    $("#wPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#w-nama").focus();
  }
  function closeWForm() { resetWForm(false); $("#wPanel").hidden = true; $("#w-msg").textContent = ""; renderWargaList(); }
  async function onWargaSubmit(ev) {
    ev.preventDefault();
    if (state.wSaving || !sb || !state.staff) return;
    var msg = $("#w-msg");
    var nama = $("#w-nama").value.trim().replace(/\s+/g, " ");
    var kk = digits($("#w-kk").value), ktp = digits($("#w-ktp").value);
    var lahir = $("#w-lahir").value;
    var telp = normPhone($("#w-telp").value);
    var gang = canonGang($("#w-gang").value);
    var rumah = $("#w-rumah").value.trim();
    var jk = pick("w-jk") || null;
    if (!nama) { msg.textContent = "Isi nama lengkap."; return; }
    if (kk && kk.length !== 16) { msg.textContent = "Nomor KK harus 16 digit. Terisi " + kk.length + " digit."; return; }
    if (ktp && ktp.length !== 16) { msg.textContent = "Nomor KTP harus 16 digit. Terisi " + ktp.length + " digit."; return; }
    if (!lahir) { msg.textContent = "Isi tanggal lahir."; return; }
    if (lahir > todayISO()) { msg.textContent = "Tanggal lahir tidak boleh di masa depan."; return; }
    if (telp && !/^\+?[0-9]{8,15}$/.test(telp)) { msg.textContent = "Nomor telepon tidak valid. Gunakan 8 sampai 15 digit."; return; }
    if (!gang) { msg.textContent = "Isi nama gang."; return; }
    if (!rumah) { msg.textContent = "Isi nomor rumah."; return; }
    if (state.wHasJk !== false && !jk) { msg.textContent = "Pilih jenis kelamin."; return; }
    var ed = state.wEdit;
    if (ktp) {
      var dup = state.warga.filter(function (w) { return w.no_ktp === ktp && (!ed || w.id !== ed.id); })[0];
      if (dup) { msg.textContent = "Nomor KTP ini sudah terdaftar atas nama " + dup.nama + "."; return; }
    }
    var row = {
      nama: nama, no_kk: kk || null, no_ktp: ktp || null, tanggal_lahir: lahir,
      status_mukim: pick("w-mukim"), status_rumah: pick("w-rumah-st"), domisili_ktp: pick("w-ktp-dom"),
      no_telepon: telp || null, gang: gang, no_rumah: rumah
    };
    // Kolom baru dari supabase-tahap5.sql. Jika belum dijalankan, simpan tanpa kolom ini.
    if (state.wHasRonda !== false) row.wajib_ronda = !$("#w-ronda").disabled && $("#w-ronda").checked;
    if (state.wHasJk !== false) { row.jenis_kelamin = jk; row.kepala_keluarga = $("#w-kepala").checked; }
    state.wSaving = true;
    var btn = $("#w-submit");
    btn.disabled = true; btn.textContent = "Menyimpan...";
    msg.textContent = "";
    try {
      var save = function () {
        return ed ? sb.from("warga").update(row).eq("id", ed.id).select() : sb.from("warga").insert(row).select();
      };
      var r = await save();
      if (r.error && /wajib_ronda|jenis_kelamin|kepala_keluarga/.test(r.error.message || "")) {
        delete row.wajib_ronda; delete row.jenis_kelamin; delete row.kepala_keluarga; state.wHasRonda = false; state.wHasJk = false;
        r = await save();
      }
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (ed) {
        var ix = state.warga.indexOf(ed);
        if (ix >= 0) state.warga[ix] = r.data[0];
        resetWForm(false);
        $("#wPanel").hidden = true;
        flashTemp("Perubahan tersimpan.", "ok");
      } else {
        state.warga.push(r.data[0]);
        $("#w-gang").value = gang;
        resetWForm(true);
        msg.textContent = "Tersimpan. Isi anggota keluarga berikutnya, atau tutup formulir.";
        $("#w-nama").focus();
      }
      renderWarga();
    } catch (e) {
      msg.textContent = errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.wSaving = false;
      btn.disabled = false;
      btn.textContent = state.wEdit ? "Simpan perubahan" : "Simpan warga";
    }
  }
  async function deleteWarga(w) {
    try {
      var r = await sb.from("warga").delete().eq("id", w.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      state.warga = state.warga.filter(function (x) { return x.id !== w.id; });
      state.wConfirmDel = null;
      if (state.wEdit && state.wEdit.id === w.id) closeWForm();
      flashTemp("Data warga dihapus.", "ok");
      renderWarga();
    } catch (e) {
      flash(errText(e, "Gagal menghapus. Coba lagi."), "err");
    }
  }

  // ---------- unduhan daftar warga ----------
  function filterDesc() {
    var f = state.wf, out = [];
    if (f.q.trim()) out.push("Pencarian: " + f.q.trim());
    if (f.umur) { var g = ageInfo(f.umur); out.push("Kelompok umur: " + g.label + " (" + g.range + ")"); }
    if (f.min !== "" || f.max !== "") out.push("Umur: " + (f.min !== "" ? f.min : "0") + " sampai " + (f.max !== "" ? f.max : "...") + " tahun");
    if (f.gang) out.push("Gang: " + $("#wf-gang").selectedOptions[0].textContent);
    if (f.mukim) out.push(f.mukim === "mukim" ? "Mukim" : "Tidak mukim");
    if (f.rumah) out.push(f.rumah === "milik" ? "Rumah milik sendiri" : "Rumah sewa");
    if (f.ktp) out.push(f.ktp === "sarimukti" ? "KTP Sarimukti Cibitung" : "KTP luar");
    return out.length ? out.join(" · ") : "Semua warga";
  }
  function wStatus(w) {
    return [w.status_mukim === "mukim" ? "Mukim" : "Tidak mukim", w.status_rumah === "milik" ? "Milik sendiri" : "Sewa", w.domisili_ktp === "sarimukti" ? "KTP Sarimukti" : "KTP luar"];
  }
  function exportWargaPdf() {
    if (!(window.jspdf && window.jspdf.jsPDF)) { flash("Pustaka PDF gagal dimuat. Muat ulang halaman.", "err"); return; }
    var list = filtered(), nik = state.admin && $("#wf-nik").checked;
    var doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(15);
    doc.text("Daftar Warga " + (state.cfg.namaRT || "RT 007/016"), 40, 44);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    doc.text("Filter: " + filterDesc(), 40, 60, { maxWidth: 760 });
    doc.text("Jumlah: " + list.length + " warga · Dicetak " + new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }), 40, 74);
    if (nik) { doc.setTextColor(180, 40, 30); doc.text("RAHASIA: dokumen ini memuat nomor KK dan KTP. Simpan dengan hati-hati.", 40, 88); doc.setTextColor(0, 0, 0); }
    var head = ["No", "Nama", "Umur", "Tgl lahir", "Gang / No. rumah", "Status", "Telepon"].concat(nik ? ["No. KK", "No. KTP"] : []);
    doc.autoTable({
      startY: nik ? 98 : 88, margin: { left: 40, right: 40 }, theme: "grid",
      head: [head],
      body: list.map(function (w, i) {
        var a = ageOf(w.tanggal_lahir), info = ageInfo(ageGroup(a));
        return [i + 1, w.nama, a == null ? "-" : a + " th" + (info ? " (" + info.label + ")" : ""), w.tanggal_lahir ? dateLabel(w.tanggal_lahir) : "-",
          (w.gang || "-") + (w.no_rumah ? " / " + w.no_rumah : ""), wStatus(w).join(", "), w.no_telepon || "-"]
          .concat(nik ? [w.no_kk || "-", w.no_ktp || "-"] : []);
      }),
      styles: { fontSize: 8, cellPadding: 4 }, headStyles: { fillColor: [217, 80, 10] },
      columnStyles: { 0: { cellWidth: 26 }, 3: { cellWidth: 62 } }
    });
    pdfFooter(doc);
    doc.save("daftar-warga-" + todayISO() + (nik ? "-lengkap" : "") + ".pdf");
  }
  // Nomor panjang ditulis sebagai ="..." supaya Excel tidak membuang angka 0 di depan atau mengubahnya jadi 3,2E+15.
  function csvNum(v) { return v ? '="' + v + '"' : ""; }
  function csvText(v) { v = String(v == null ? "" : v); return /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }
  function exportWargaCsv() {
    var list = filtered(), nik = state.admin && $("#wf-nik").checked;
    var head = ["Nama", "Umur", "Tanggal lahir", "Kelompok umur", "Gang", "No rumah", "Tempat tinggal", "Status rumah", "Alamat KTP", "Telepon"].concat(nik ? ["No KK", "No KTP"] : []);
    var lines = [head.map(csvCell).join(",")];
    list.forEach(function (w) {
      var a = ageOf(w.tanggal_lahir), st = wStatus(w), info = ageInfo(ageGroup(a));
      var cells = [csvText(w.nama), a == null ? "" : a, w.tanggal_lahir || "", info ? info.label : "", csvText(w.gang), csvText(w.no_rumah), st[0], st[1], st[2], csvNum(w.no_telepon)];
      if (nik) cells.push(csvNum(w.no_kk), csvNum(w.no_ktp));
      lines.push(cells.map(csvCell).join(","));
    });
    downloadBlob(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), "daftar-warga-" + todayISO() + (nik ? "-lengkap" : "") + ".csv");
  }

  // ======================================================================
  // TAHAP 3: PENGUMUMAN, INFO PENTING, LAPORAN WARGA
  // ======================================================================
  Object.assign(state, {
    peng: [], pLoaded: false, pError: null, pEdit: null, pConfirmDel: null, pSaving: false,
    kontak: [], kLoaded: false, kError: null, kEdit: null, kConfirmDel: null, kSaving: false,
    lap: [], lLoaded: false, lError: null, lFilter: "all", lLimit: 15, lManage: null, lConfirmDel: null,
    lDraft: null, lSaving: false, lSending: false, lSrc: null
  });
  var lSeq = 0;

  function secErr(e, what, label) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205" || c === "42501") {
      return "Tabel " + what + " belum siap. Jalankan supabase-tahap3.sql di SQL Editor Supabase.";
    }
    return label + " belum bisa dimuat. " + (e && e.message ? "[" + (c ? c + ": " : "") + e.message + "]" : "Periksa koneksi internet.");
  }
  async function fetchRows(table, order) {
    var out = [], from = 0, size = 1000;
    for (;;) {
      var q = sb.from(table).select("*");
      q = order(q);
      var r = await q.range(from, from + size - 1);
      if (r.error) throw r.error;
      out = out.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return out;
  }
  function tsDate(ts) { return dateLabel(isoDate(new Date(ts))); }
  function daysUntil(iso) {
    var p = iso.split("-").map(Number), t = new Date();
    var a = new Date(p[0], p[1] - 1, p[2]), b = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    return Math.round((a - b) / 86400000);
  }
  function phoneTel(v) { return String(v || "").replace(/[^\d+]/g, ""); }
  function waLink(v) {
    var d = digits(v);
    if (/^0/.test(d)) d = "62" + d.slice(1);
    return /^62\d{8,13}$/.test(d) ? "https://wa.me/" + d : null;
  }
  function validPhone(v) { var n = digits(v).length; return n >= 3 && n <= 16 && /^[\d\s+().-]+$/.test(v); }
  function newId() { return window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2); }

  // ---------- pengumuman ----------
  state.pVotes = {};
  state.pMyVote = {};
  function parsePengPoll(isi) {
    var s = String(isi || "");
    var m = /\n*\[POLL\]\s*\n([\s\S]+)$/i.exec(s);
    if (!m) return { body: s.trim(), options: [] };
    var body = s.slice(0, m.index).trim();
    var opts = m[1].split(/\r?\n/).map(function (line) {
      return line.replace(/^\s*[-*•]\s*/, "").trim();
    }).filter(Boolean).slice(0, 10);
    return { body: body, options: opts.length >= 2 ? opts : [] };
  }
  function loadLocalPVotes() {
    try { return JSON.parse(localStorage.getItem("wargaseven_pvotes") || "{}") || {}; } catch (e) { return {}; }
  }
  function saveLocalPVotes(map) {
    try { localStorage.setItem("wargaseven_pvotes", JSON.stringify(map)); } catch (e) { /* abaikan */ }
  }
  async function loadPengVotes() {
    if (!sb) return;
    try {
      var rows = await fetchRows("pengumuman_votes", function (q) { return q; });
      var me = getLikerId(), counts = {}, mine = {};
      rows.forEach(function (r) {
        if (!counts[r.pengumuman_id]) counts[r.pengumuman_id] = {};
        counts[r.pengumuman_id][r.option_idx] = (counts[r.pengumuman_id][r.option_idx] || 0) + 1;
        if (r.voter_id === me) mine[r.pengumuman_id] = r.option_idx;
      });
      state.pVotes = counts;
      state.pMyVote = mine;
      saveLocalPVotes(mine);
      renderPinned();
    } catch (e) {
      state.pMyVote = loadLocalPVotes();
    }
  }
  async function castPengVote(p, idx) {
    var prev = state.pMyVote[p.id];
    if (prev === idx) return;
    if (!state.pVotes[p.id]) state.pVotes[p.id] = {};
    if (prev != null && state.pVotes[p.id][prev]) state.pVotes[p.id][prev] = Math.max(0, state.pVotes[p.id][prev] - 1);
    state.pVotes[p.id][idx] = (state.pVotes[p.id][idx] || 0) + 1;
    state.pMyVote[p.id] = idx;
    saveLocalPVotes(state.pMyVote);
    renderPinned();
    if (!sb) return;
    try {
      await sb.from("pengumuman_votes").upsert({
        pengumuman_id: p.id,
        voter_id: getLikerId(),
        option_idx: idx
      }, { onConflict: "pengumuman_id,voter_id" });
    } catch (e) { /* fallback lokal tetap tersimpan */ }
  }
  function pollBoxEl(p, opts) {
    var map = state.pVotes[p.id] || {};
    var mine = state.pMyVote[p.id];
    var total = 0;
    opts.forEach(function (_, i) { total += Number(map[i]) || 0; });
    if (mine != null && !total) total = 1;
    var box = h("div", { class: "poll-box" },
      h("span", { class: "poll-title" }, "Polling Warga"));
    opts.forEach(function (label, i) {
      var cnt = Number(map[i]) || (mine === i && !Object.keys(map).length ? 1 : 0);
      var pct = total ? Math.round((cnt / total) * 100) : 0;
      var chosen = mine === i;
      box.append(h("button", {
        type: "button",
        class: "poll-opt" + (chosen ? " chosen" : ""),
        "aria-pressed": String(chosen),
        onclick: function () { castPengVote(p, i); }
      },
        h("span", { class: "poll-fill", style: "width:" + pct + "%" }),
        h("span", { class: "poll-lbl" }, (chosen ? "✓ " : "") + label),
        h("span", { class: "poll-stat" }, pct + "% · " + cnt)));
    });
    box.append(h("span", { class: "poll-foot" }, "Total: " + total + " suara · Klik pilihan untuk vote / ubah pilihan"));
    return box;
  }
  async function loadPengumuman() {
    if (!sb) return;
    try {
      state.peng = await fetchRows("pengumuman", function (q) {
        return q.order("acara_tanggal", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
      });
      state.pError = null;
      loadPengVotes();
    } catch (e) {
      console.error("Gagal memuat pengumuman:", e);
      state.pError = e || {};
    }
    state.pLoaded = true;
    renderAll();
  }
  function pEnd(p) { return p.tampil_sampai || p.acara_tanggal || ""; }
  function pActive(p) { var e = pEnd(p); return !e || e >= todayISO(); }
  function pSorted(list) {
    return list.slice().sort(function (a, b) {
      if (a.acara_tanggal && b.acara_tanggal) return a.acara_tanggal < b.acara_tanggal ? -1 : a.acara_tanggal > b.acara_tanggal ? 1 : 0;
      if (a.acara_tanggal) return -1;
      if (b.acara_tanggal) return 1;
      return String(b.created_at).localeCompare(String(a.created_at));
    });
  }
  function pinEl(p) {
    var n = p.acara_tanggal ? daysUntil(p.acara_tanggal) : null;
    var when = n === null ? null : n === 0 ? "Hari ini" : n === 1 ? "Besok" : n > 1 ? n + " hari lagi" : null;
    var meta = h("dl", { class: "pinmeta" });
    [["Tanggal", p.acara_tanggal ? longDate(p.acara_tanggal) : ""], ["Jam", p.acara_jam], ["Tempat", p.tempat]].forEach(function (kv) {
      if (kv[1]) meta.append(h("div", {}, h("dt", {}, kv[0]), h("dd", {}, kv[1])));
    });
    var ico = h("span", { class: "pinico", "aria-hidden": "true" });
    ico.innerHTML = TAB_ICONS.iklan;
    var parsed = parsePengPoll(p.isi);
    var bodyTxt = parsed.body;
    var long = bodyTxt && bodyTxt.length > 220;
    var txt = bodyTxt ? h("p", { class: "pintext" + (long ? " clamp" : "") }, bodyTxt) : null;
    var more = null;
    if (long) {
      more = h("button", { type: "button", class: "linkbtn more", "aria-expanded": "false" }, "Baca selengkapnya");
      more.addEventListener("click", function () {
        var open = txt.classList.toggle("clamp") === false;
        more.textContent = open ? "Tutup" : "Baca selengkapnya";
        more.setAttribute("aria-expanded", String(open));
      });
    }
    var poll = parsed.options.length ? pollBoxEl(p, parsed.options) : null;
    var pinTitle = parsed.options.length
      ? "Voting / Polling"
      : ((p.acara_tanggal || p.acara_jam || p.tempat) ? "Pengumuman" : "Informasi penting");
    return h("article", { class: "pin" },
      h("div", { class: "pinhead" },
        h("span", { class: "pinlabel" }, ico, pinTitle),
        when ? h("span", { class: "pinwhen" + (n === 0 ? " today" : "") }, when) : null),
      h("div", { class: "pinbody" },
        h("h2", { class: "pintitle" }, p.judul),
        meta.children.length ? meta : null,
        txt, more, poll,
        h("div", { class: "pinfoot" },
          waShareLink(pengShareText(p), "Bagikan pengumuman ke WhatsApp: " + p.judul),
          p.oleh_label ? h("span", { class: "pinby" }, "Diumumkan oleh " + p.oleh_label) : null)));
  }
  function renderPinned() {
    var box = $("#pinned");
    box.textContent = "";
    var list = (state.pLoaded && !state.pError) ? pSorted(state.peng.filter(pActive)) : [];
    list.forEach(function (p) { box.append(pinEl(p)); });
    box.hidden = !list.length;
  }
  function renderPengAdmin() {
    $("#btn-aadd").hidden = !state.admin;
    var err = $("#a-error"), panel = $("#a-admin");
    if (!state.admin) {
      err.hidden = true; panel.hidden = true;
      if (!$("#aPanel").hidden) { resetAForm(); $("#aPanel").hidden = true; }
      return;
    }
    if (state.pError) { err.textContent = secErr(state.pError, "pengumuman", "Pengumuman"); err.hidden = false; } else err.hidden = true;
    var ul = $("#a-admin-list");
    ul.textContent = "";
    var all = pSorted(state.peng);
    panel.hidden = !state.pLoaded || !!state.pError;
    if (!all.length) { ul.append(h("li", { class: "hint" }, "Belum ada pengumuman. Klik Buat pengumuman untuk menyematkan yang pertama.")); return; }
    all.forEach(function (p) {
      var act = h("div", { class: "rowact left" });
      if (state.pConfirmDel === p.id) {
        act.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { deletePeng(p); } }, "Ya, hapus"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.pConfirmDel = null; renderPengAdmin(); } }, "Batal"));
      } else {
        act.append(
          h("button", { type: "button", class: "btn ghost small", onclick: function () { openAForm(p); } }, "Ubah"),
          h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.pConfirmDel = p.id; renderPengAdmin(); } }, "Hapus"));
      }
      var sub = [];
      if (p.acara_tanggal) sub.push(dateLabel(p.acara_tanggal) + (p.acara_jam ? ", " + p.acara_jam : ""));
      var e = pEnd(p);
      sub.push(!e ? "Tampil sampai dihapus" : pActive(p) ? "Tampil sampai " + dateLabel(e) : "Sudah berakhir");
      ul.append(h("li", { class: "arow" + (pActive(p) ? "" : " ended") },
        h("div", { class: "agrow" }, h("strong", {}, p.judul), h("span", { class: "hint" }, sub.join(" · "))), act));
    });
  }
  function syncAFormMode() {
    var t = pick("a-type") || "pengumuman";
    var isAcara = t === "pengumuman";
    var isVote = t === "voting";
    $("#a-tgl-wrap").hidden = !isAcara;
    $("#a-jam-wrap").hidden = !isAcara;
    $("#a-tempat-wrap").hidden = !isAcara;
    $("#a-poll-wrap").hidden = !isVote;
    $("#a-isi-lbl").textContent = isVote ? "Pertanyaan / keterangan voting" : (t === "informasi" ? "Isi informasi penting" : "Isi pengumuman");
  }
  function resetAForm() {
    $("#aform").reset();
    setPick("a-type", "pengumuman");
    state.pEdit = null;
    $("#aform-title").textContent = "Buat pengumuman";
    $("#a-submit").textContent = "Terbitkan";
    $("#a-count").textContent = "0 / 2000";
    syncAFormMode();
  }
  function openAForm(p) {
    resetAForm();
    $("#a-msg").textContent = "";
    state.pConfirmDel = null;
    if (p) {
      state.pEdit = p;
      var parsed = parsePengPoll(p.isi);
      var autoType = parsed.options.length ? "voting" : ((p.acara_tanggal || p.acara_jam || p.tempat) ? "pengumuman" : "informasi");
      setPick("a-type", autoType);
      $("#aform-title").textContent = "Ubah pengumuman";
      $("#a-submit").textContent = "Simpan perubahan";
      $("#a-judul").value = p.judul || "";
      $("#a-tanggal").value = p.acara_tanggal || "";
      $("#a-jam").value = p.acara_jam || "";
      $("#a-tempat").value = p.tempat || "";
      $("#a-isi").value = parsed.body || "";
      $("#a-poll").value = parsed.options.join("\n");
      $("#a-sampai").value = p.tampil_sampai || "";
      $("#a-count").textContent = (parsed.body || "").length + " / 2000";
      syncAFormMode();
    }
    $("#aPanel").hidden = false;
    renderPengAdmin();
    $("#aPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#a-judul").focus();
  }
  function closeAForm() { resetAForm(); $("#aPanel").hidden = true; $("#a-msg").textContent = ""; renderPengAdmin(); }
  async function onPengSubmit(ev) {
    ev.preventDefault();
    if (state.pSaving || !sb || !state.admin) return;
    var msg = $("#a-msg");
    var aType = pick("a-type") || "pengumuman";
    var isAcara = aType === "pengumuman";
    var isVote = aType === "voting";
    var judul = $("#a-judul").value.trim().replace(/\s+/g, " ");
    var tanggal = isAcara ? $("#a-tanggal").value : "", sampai = $("#a-sampai").value;
    if (!judul) { msg.textContent = "Isi judul pengumuman."; return; }
    var end = sampai || tanggal;
    if (end && end < todayISO()) { msg.textContent = "Tanggal tampil sudah lewat, jadi pengumuman tidak akan terlihat oleh warga."; return; }
    var pollLines = isVote ? $("#a-poll").value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 10) : [];
    if (isVote && pollLines.length < 2) { msg.textContent = "Isi minimal 2 pilihan untuk polling."; return; }
    var isiBody = $("#a-isi").value.replace(/\r\n/g, "\n").trim();
    if (pollLines.length >= 2) {
      isiBody = (isiBody ? isiBody + "\n\n" : "") + "[POLL]\n" + pollLines.map(function (o) { return "- " + o; }).join("\n");
    }
    var row = {
      judul: judul,
      isi: isiBody,
      acara_tanggal: tanggal || null,
      acara_jam: isAcara ? ($("#a-jam").value.trim() || null) : null,
      tempat: isAcara ? ($("#a-tempat").value.trim() || null) : null,
      tampil_sampai: sampai || null
    };
    state.pSaving = true;
    var btn = $("#a-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    try {
      var ed = state.pEdit;
      var r = ed ? await sb.from("pengumuman").update(row).eq("id", ed.id).select()
                 : await sb.from("pengumuman").insert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      var wasEdit = !!ed;
      resetAForm();
      $("#aPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan tersimpan." : "Pengumuman diterbitkan.", "ok");
      await loadPengumuman();
    } catch (e) {
      var pc = e && e.code ? String(e.code) : "";
      msg.textContent = (pc === "42P01" || pc === "PGRST205") ? "Tabel pengumuman belum dibuat. Jalankan supabase-tahap3.sql di SQL Editor Supabase."
        : errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.pSaving = false;
      btn.disabled = false;
      btn.textContent = state.pEdit ? "Simpan perubahan" : "Terbitkan";
    }
  }
  async function deletePeng(p) {
    try {
      var r = await sb.from("pengumuman").delete().eq("id", p.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      state.pConfirmDel = null;
      if (state.pEdit && state.pEdit.id === p.id) closeAForm();
      flashTemp("Pengumuman dihapus.", "ok");
      await loadPengumuman();
    } catch (e) { flash(errText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }

  // ---------- info penting ----------
  var KCATS = [["darurat", "Darurat"], ["pengurus", "Pengurus RT dan RW"], ["keamanan", "Keamanan"], ["lainnya", "Lainnya"]];
  async function loadKontak() {
    if (!sb) return;
    try {
      state.kontak = await fetchRows("kontak", function (q) { return q.order("urutan", { ascending: true }).order("nama", { ascending: true }); });
      state.kError = null;
    } catch (e) {
      console.error("Gagal memuat kontak:", e);
      state.kError = e || {};
    }
    state.kLoaded = true;
    renderAll();
  }
  var KFOTO_DIR = "kontak/";
  var ICON_TEL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';
  var ICON_WA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" focusable="false"><path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.9L2 22l5.25-1.38A9.9 9.9 0 1 0 12.04 2zm0 1.8a8.1 8.1 0 1 1-4.3 15l-.3-.18-3.1.82.83-3.03-.2-.31A8.1 8.1 0 0 1 12.04 3.8zM8.6 7.4c-.2 0-.5.07-.75.35-.25.27-.97.95-.97 2.3s1 2.7 1.13 2.88c.14.18 1.93 3.07 4.77 4.18 2.36.93 2.84.75 3.35.7.52-.04 1.66-.68 1.9-1.33.23-.66.23-1.22.16-1.34-.07-.12-.25-.2-.52-.33-.27-.14-1.6-.79-1.85-.88-.25-.09-.43-.14-.6.14-.18.27-.7.88-.86 1.06-.16.18-.32.2-.59.07-.27-.14-1.15-.42-2.2-1.35-.81-.72-1.36-1.62-1.52-1.89-.16-.27-.02-.42.12-.55.12-.12.27-.32.4-.48.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.48-.07-.14-.6-1.5-.84-2.05-.22-.52-.45-.45-.6-.46h-.5z"/></svg>';
  function icoBtn(cls, href, svg, label, ext) {
    var a = h("a", { class: "iconbtn " + cls, href: href, "aria-label": label, title: label });
    if (ext) { a.target = "_blank"; a.rel = "noopener"; }
    var s = h("span", { class: "ico", "aria-hidden": "true" });
    s.innerHTML = svg;
    a.append(s);
    return a;
  }
  var HONOR = /^(bapak|bpk|pak|ibu|bu|haji|hj|h|dr|drs|ir|ustaz|ustadz|ustadzah|kh|kak|mas|mbak|om|tante)\.?$/i;
  function inisial(nama) {
    var w = String(nama || "").replace(/[^\p{L}\p{N}\s.'-]/gu, " ").split(/\s+/).filter(Boolean);
    var core = w.filter(function (x) { return !HONOR.test(x); });
    if (!core.length) core = w;
    var out = core.slice(0, 2).map(function (x) { return Array.from(x.replace(/^[.'-]+/, ""))[0] || ""; }).join("");
    return (out || "?").toLocaleUpperCase("id-ID");
  }
  function avatarTone(nama) {
    var n = 0, t = String(nama || "");
    for (var i = 0; i < t.length; i++) n = (n * 31 + t.charCodeAt(i)) >>> 0;
    return n % 4;
  }
  function kAvatar(k) {
    var box = h("div", { class: "kavatar tone" + avatarTone(k.nama) });
    var ini = h("span", { class: "kini", "aria-hidden": "true" }, inisial(k.nama));
    box.append(ini);
    if (k.foto_path) {
      var img = h("img", { src: proofUrl(k.foto_path), alt: "Foto " + k.nama, loading: "lazy", decoding: "async", width: "96", height: "96" });
      img.addEventListener("error", function () { img.remove(); box.classList.add("noimg"); });
      box.append(img);
    }
    return box;
  }
  function kRow(k) {
    var tel = phoneTel(k.telepon), wa = waLink(k.telepon);
    var calls = h("div", { class: "kcall" },
      icoBtn("tel", "tel:" + tel, ICON_TEL, "Telepon " + k.nama),
      wa ? icoBtn("wa", wa, ICON_WA, "WhatsApp " + k.nama, true) : null);
    var links = null;
    if (state.admin) {
      links = h("div", { class: "rowact left" });
      if (state.kConfirmDel === k.id) {
        links.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { deleteKontak(k); } }, "Ya, hapus"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.kConfirmDel = null; renderInfo(); } }, "Batal"));
      } else {
        links.append(
          h("button", { type: "button", class: "btn ghost small", onclick: function () { openKForm(k); } }, "Ubah"),
          h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.kConfirmDel = k.id; renderInfo(); } }, "Hapus"));
      }
    }
    return h("li", { class: "kcard kc" + (state.kEdit && state.kEdit.id === k.id ? " editing" : "") },
      kAvatar(k),
      h("div", { class: "kbody" },
        h("div", { class: "kmain" },
          h("strong", { class: "kname" }, k.nama),
          k.peran ? h("span", { class: "kperan" }, k.peran) : null,
          h("span", { class: "kphone num" }, k.telepon),
          k.catatan ? h("span", { class: "hint" }, k.catatan) : null),
        calls, links));
  }
  var kPreviewUrl = null;
  function setKPreview(src) {
    if (kPreviewUrl) { URL.revokeObjectURL(kPreviewUrl); kPreviewUrl = null; }
    var img = $("#k-preview"), wrapEl = $("#k-preview-wrap");
    if (!src) { img.removeAttribute("src"); wrapEl.hidden = true; return; }
    img.src = src; wrapEl.hidden = false;
  }
  // Foto kontak dipotong persegi di bagian tengah dan dikecilkan supaya ringan.
  async function prepareAvatar(file, type) {
    var src = null;
    try {
      src = await loadImageForCanvas(file);
      var w = src.naturalWidth || src.width;
      var h = src.naturalHeight || src.height;
      var side = Math.min(w, h), size = Math.min(480, side);
      if (!size) throw new Error("Dimensi gambar tidak valid.");
      var cv = document.createElement("canvas");
      cv.width = size; cv.height = size;
      var ctx = cv.getContext("2d");
      if (!ctx) throw new Error("Canvas tidak tersedia.");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
      var out = await compressCanvas(cv, file.size);
      if (!out) throw new Error("Kompresi gambar gagal.");
      return out;
    } catch (e) {
      throw { code: "COMPRESS_ERROR", message: "Foto kontak gagal dikompres sebelum disimpan. Pastikan file gambar tidak rusak lalu coba lagi." };
    } finally {
      if (src && typeof src.close === "function") src.close();
    }
  }
  function renderInfo() {
    $("#btn-kadd").hidden = !state.admin;
    if (!state.admin && !$("#kPanel").hidden) { resetKForm(); $("#kPanel").hidden = true; }
    var wrap = $("#k-list"), err = $("#k-error");
    wrap.textContent = "";
    if (!sb) { err.hidden = true; wrap.append(h("p", { class: "empty card" }, "Portal belum terhubung ke Supabase. Isi file config.js sesuai panduan di README.")); return; }
    if (state.kError) { err.textContent = secErr(state.kError, "kontak", "Kontak penting"); err.hidden = false; return; }
    err.hidden = true;
    if (!state.kLoaded) { wrap.append(h("p", { class: "empty card" }, "Memuat kontak penting...")); return; }
    if (!state.kontak.length) {
      wrap.append(h("p", { class: "empty card" }, state.admin ? "Belum ada kontak. Klik Tambah kontak untuk mengisi nomor ketua RT, ambulans, dan lainnya." : "Belum ada info yang dipublikasikan."));
      return;
    }
    KCATS.forEach(function (c) {
      var items = state.kontak.filter(function (k) { return (KCATS.some(function (x) { return x[0] === k.kategori; }) ? k.kategori : "lainnya") === c[0]; });
      if (!items.length) return;
      var ul = h("ul", { class: "plain kgrid" });
      items.forEach(function (k) { ul.append(kRow(k)); });
      wrap.append(h("section", { class: "kgroup" }, h("h3", {}, c[1]), ul));
    });
  }
  function resetKForm() {
    $("#kform").reset();
    state.kEdit = null;
    setOptions($("#k-kategori"), KCATS);
    $("#kform-title").textContent = "Tambah kontak";
    $("#k-submit").textContent = "Simpan";
    $("#k-urutan").value = "0";
    $("#k-hapusfoto-wrap").hidden = true;
    setKPreview(null);
  }
  function openKForm(k) {
    resetKForm();
    $("#k-msg").textContent = "";
    state.kConfirmDel = null;
    if (k) {
      state.kEdit = k;
      $("#kform-title").textContent = "Ubah kontak";
      $("#k-submit").textContent = "Simpan perubahan";
      $("#k-kategori").value = k.kategori;
      $("#k-nama").value = k.nama || "";
      $("#k-peran").value = k.peran || "";
      $("#k-telp").value = k.telepon || "";
      $("#k-catatan").value = k.catatan || "";
      $("#k-urutan").value = String(k.urutan || 0);
      if (k.foto_path) { setKPreview(proofUrl(k.foto_path)); $("#k-hapusfoto-wrap").hidden = false; }
    }
    $("#kPanel").hidden = false;
    renderInfo();
    $("#kPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#k-nama").focus();
  }
  function closeKForm() { resetKForm(); $("#kPanel").hidden = true; $("#k-msg").textContent = ""; renderInfo(); }
  async function onKontakSubmit(ev) {
    ev.preventDefault();
    if (state.kSaving || !sb || !state.admin) return;
    var msg = $("#k-msg");
    var nama = $("#k-nama").value.trim().replace(/\s+/g, " "), telp = $("#k-telp").value.trim();
    if (!nama) { msg.textContent = "Isi nama."; return; }
    if (!telp) { msg.textContent = "Isi nomor telepon."; return; }
    if (!validPhone(telp)) { msg.textContent = "Nomor telepon hanya boleh berisi angka, spasi, tanda + dan -, sepanjang 3 sampai 16 angka."; return; }
    var urutan = parseInt($("#k-urutan").value, 10);
    var kfile = $("#k-foto").files[0], ktype = null;
    if (kfile) {
      ktype = fileType(kfile);
      if (!ktype || ktype === "application/pdf") { msg.textContent = "Foto harus berformat JPG, PNG, atau WebP. Foto HEIC dari iPhone perlu diubah ke JPG."; return; }
    }
    var row = {
      kategori: $("#k-kategori").value, nama: nama, peran: $("#k-peran").value.trim() || null,
      telepon: telp, catatan: $("#k-catatan").value.trim() || null, urutan: isNaN(urutan) ? 0 : Math.max(0, Math.min(999, urutan))
    };
    state.kSaving = true;
    var btn = $("#k-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    var kUploaded = null, kOld = null;
    try {
      var ed = state.kEdit;
      if (kfile) {
        var prep = await prepareAvatar(kfile, ktype);
        kUploaded = KFOTO_DIR + newId() + "." + TYPE_EXT[prep.type];
        var up = await sb.storage.from(BUCKET).upload(kUploaded, prep.blob, { contentType: prep.type, upsert: false });
        if (up.error) throw up.error;
        row.foto_path = kUploaded;
        kOld = ed && ed.foto_path ? ed.foto_path : null;
      } else if (ed && ed.foto_path && $("#k-hapusfoto").checked) {
        row.foto_path = null; kOld = ed.foto_path;
      }
      var r = ed ? await sb.from("kontak").update(row).eq("id", ed.id).select()
                 : await sb.from("kontak").insert(row).select();
      if (r.error && "foto_path" in row && /foto_path/.test(r.error.message || "")) {
        if (kfile) throw { code: "KOLOM", message: "Kolom foto belum ada. Jalankan supabase-tahap6.sql di SQL Editor Supabase." };
        delete row.foto_path; kOld = null;
        r = ed ? await sb.from("kontak").update(row).eq("id", ed.id).select() : await sb.from("kontak").insert(row).select();
      }
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (kOld) sb.storage.from(BUCKET).remove([kOld]);
      var wasEdit = !!ed;
      resetKForm();
      $("#kPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan tersimpan." : "Kontak ditambahkan.", "ok");
      await loadKontak();
    } catch (e) {
      if (kUploaded) sb.storage.from(BUCKET).remove([kUploaded]);
      msg.textContent = e && e.code === "KOLOM" ? e.message : errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.kSaving = false;
      btn.disabled = false;
      btn.textContent = state.kEdit ? "Simpan perubahan" : "Simpan";
    }
  }
  async function deleteKontak(k) {
    try {
      var r = await sb.from("kontak").delete().eq("id", k.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (k.foto_path) sb.storage.from(BUCKET).remove([k.foto_path]);
      state.kConfirmDel = null;
      if (state.kEdit && state.kEdit.id === k.id) closeKForm();
      flashTemp("Kontak dihapus.", "ok");
      await loadKontak();
    } catch (e) { flash(errText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }

  // ---------- laporan warga ----------
  var LKAT = [["jalan", "Jalan rusak"], ["lampu", "Lampu jalan"], ["sampah", "Sampah"], ["saluran", "Saluran air atau selokan"],
              ["keamanan", "Keamanan"], ["fasilitas", "Fasilitas umum"], ["lainnya", "Lainnya"]];
  var LSTAT = [["dilaporkan", "Dilaporkan"], ["dikerjakan", "Dikerjakan"], ["selesai", "Selesai"]];
  var PSTAT = [["dilaporkan", "Diajukan"], ["dikerjakan", "Dirumuskan"], ["selesai", "Disetujui"]];
  var LFOTO_DIR = "laporan/";
  function labelOf(list, id) { var f = list.filter(function (x) { return x[0] === id; })[0]; return f ? f[1] : id; }

  async function loadLaporan() {
    if (!sb) return;
    var seq = ++lSeq;
    var table = state.admin ? "laporan" : "laporan_publik";
    state.lSrc = table;
    var rows = null, error = null;
    try {
      rows = await fetchRows(table, function (q) { return q.order("created_at", { ascending: false }); });
    } catch (e) {
      console.error("Gagal memuat laporan:", e);
      error = e || {};
    }
    if (seq !== lSeq) return;
    if (error) state.lError = error; else { state.lap = rows; state.lError = null; }
    state.lLoaded = true;
    renderAll();
  }
  function lErrText(e) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "COMPRESS_ERROR") return e.message || "Foto gagal dikompres sebelum dikirim.";
    if (c === "P0001" && e.message) return e.message;
    if (c === "42P01" || c === "PGRST205") return "Fitur laporan belum diaktifkan oleh pengurus.";
    var m = e && e.message ? String(e.message).toLowerCase() : "";
    if (m.indexOf("exceeded") >= 0 || String(c) === "413") return "Foto terlalu besar. Pilih foto yang lebih kecil.";
    return "Gagal mengirim laporan. Periksa koneksi internet lalu coba lagi.";
  }
  function isPengajuan(r) { return !!(r && typeof r.judul === "string" && /^\[PENGAJUAN\]/i.test(r.judul)); }
  function renderLapChips() {
    var box = $("#l-chips");
    box.textContent = "";
    var pgCount = state.lap.filter(isPengajuan).length;
    var counts = {
      all: state.lap.length,
      pelaporan: state.lap.length - pgCount,
      pengajuan: pgCount
    };
    LSTAT.forEach(function (s) { counts[s[0]] = state.lap.filter(function (r) { return r.status === s[0]; }).length; });
    [["all", "Semua"], ["pelaporan", "Pelaporan"], ["pengajuan", "Pengajuan"]].concat(LSTAT).forEach(function (s) {
      box.append(h("button", {
        type: "button", class: "chipbtn", "aria-pressed": String(state.lFilter === s[0]),
        onclick: function () { state.lFilter = s[0]; state.lLimit = 15; renderLaporan(); }
      }, s[1], h("span", { class: "n" }, String(counts[s[0]]))));
    });
  }
  function stepsEl(r) {
    var pg = isPengajuan(r);
    var stList = pg ? PSTAT : LSTAT;
    var idx = { dilaporkan: 0, dikerjakan: 1, selesai: 2 }[r.status];
    var ol = h("ol", { class: "steps", "aria-label": pg ? "Alur pengajuan" : "Perkembangan pelaporan" });
    [[stList[0][1], r.created_at], [stList[1][1], r.dikerjakan_pada], [stList[2][1], r.selesai_pada]].forEach(function (s, i) {
      ol.append(h("li", { class: i < idx ? "done" : i === idx ? "now" : "" },
        h("span", { class: "stepname" }, s[0]),
        h("span", { class: "stepdate" }, s[1] ? tsDate(s[1]) : "-")));
    });
    return ol;
  }
  function manageEl(r) {
    var pg = isPengajuan(r);
    var stList = pg ? PSTAT : LSTAT;
    var d = state.lDraft && state.lDraft.id === r.id ? state.lDraft : { id: r.id, status: r.status, note: r.catatan_pengurus || "" };
    state.lDraft = d;
    var sel = h("select", { id: "lm-status" });
    stList.forEach(function (s) { sel.append(h("option", { value: s[0] }, s[1])); });
    sel.value = d.status;
    sel.addEventListener("input", function () { d.status = sel.value; });
    var note = h("textarea", { id: "lm-note", rows: "3", maxlength: "1000", placeholder: pg ? "Contoh: Sudah masuk agenda rapat RT bulan ini." : "Contoh: Sudah dihubungi PLN, perbaikan dijadwalkan Senin." });
    note.value = d.note;
    note.addEventListener("input", function () { d.note = note.value; });
    var act = h("div", { class: "rowact left" },
      h("button", { type: "button", class: "btn small", id: "lm-save", onclick: function () { saveLaporan(r); } }, "Simpan status"),
      h("button", { type: "button", class: "btn ghost small", onclick: function () { toggleTampil(r); } }, r.tampil ? "Sembunyikan dari warga" : "Tampilkan lagi"));
    if (state.lConfirmDel === r.id) {
      act.append(
        h("button", { type: "button", class: "btn danger small", onclick: function () { deleteLaporan(r); } }, pg ? "Ya, hapus pengajuan" : "Ya, hapus laporan"),
        h("button", { type: "button", class: "btn ghost small", onclick: function () { state.lConfirmDel = null; renderLaporan(); } }, "Batal"));
    } else {
      act.append(h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.lConfirmDel = r.id; renderLaporan(); } }, "Hapus"));
    }
    return h("div", { class: "manage" },
      h("div", { class: "field" }, h("label", { for: "lm-status" }, "Status"), sel),
      h("div", { class: "field" }, h("label", { for: "lm-note" }, "Catatan untuk warga (tampil di bawah)"), note),
      act);
  }
  function laporEl(r) {
    var pg = isPengajuan(r);
    var stLabel = labelOf(pg ? PSTAT : LSTAT, r.status);
    var subLine = pg
      ? (r.lokasi ? h("p", { class: "postdate" }, "Tujuan / Lokasi: " + r.lokasi) : null)
      : h("p", { class: "postdate" }, "Kejadian " + longDate(r.tanggal_kejadian) + (r.lokasi ? " · " + r.lokasi : ""));
    var body = h("div", { class: "postbody" },
      h("div", { class: "lhead" },
        h("span", { class: "status st-" + r.status }, stLabel),
        pg ? h("span", { class: "chip pengajuan" }, "Pengajuan") : h("span", { class: "chip" }, "Pelaporan"),
        h("span", { class: "chip" }, labelOf(LKAT, r.kategori)),
        state.admin && r.tampil === false ? h("span", { class: "chip alt" }, "Disembunyikan") : null),
      h("h3", {}, r.judul),
      subLine,
      r.isi ? h("p", { class: "posttext" }, r.isi) : null,
      stepsEl(r),
      r.catatan_pengurus ? h("p", { class: "pnote" }, h("strong", {}, "Catatan pengurus: "), r.catatan_pengurus) : null);
    if (state.admin) {
      var who = [r.nama_pelapor, r.kontak_pelapor].filter(Boolean).join(" · ");
      body.append(h("p", { class: "hint" }, (pg ? "Pengaju" : "Pelapor") + " (hanya terlihat pengurus): " + (who || "tidak dicantumkan")));
      if (state.lManage === r.id) body.append(manageEl(r));
      body.append(h("div", { class: "rowact left" },
        h("button", {
          type: "button", class: "btn ghost small", "aria-expanded": String(state.lManage === r.id),
          onclick: function () { state.lManage = state.lManage === r.id ? null : r.id; state.lConfirmDel = null; state.lDraft = null; renderLaporan(); }
        }, state.lManage === r.id ? "Tutup" : "Kelola")));
    }
    var card = h("article", { class: "postcard" + (state.lManage === r.id ? " editing" : "") });
    if (r.foto_path) {
      card.append(h("button", {
        type: "button", class: "postimg", "aria-label": "Perbesar foto: " + r.judul,
        onclick: function (ev) { openPhoto({ foto_path: r.foto_path, judul: r.judul }, ev.currentTarget); }
      }, h("img", { src: proofUrl(r.foto_path), alt: "", loading: "lazy" })));
    }
    card.append(body, h("div", { class: "lap-cmt-wrap" }, h("div", { class: "rowact left" }, commentToggleBtn("laporan", r.id)), commentsThreadEl("laporan", r.id)));
    return h("li", { class: "post lap" }, card);
  }
  function renderLapChart() {
    var box = $("#l-chart");
    box.textContent = "";
    var all = state.lap || [];
    if (!all.length) { box.hidden = true; return; }
    box.hidden = false;

    var pg = all.filter(isPengajuan).length;
    var pel = all.length - pg;
    var r = 46, circ = 2 * Math.PI * r;
    var lenPel = (pel / all.length) * circ;
    var lenPg = circ - lenPel;
    var svg = svgEl("svg", { viewBox: "0 0 124 124", width: 124, height: 124, role: "img", "aria-label": "Diagram statistik pelaporan dan pengajuan" });
    svg.appendChild(svgEl("circle", { cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--track)", "stroke-width": 16 }));
    if (lenPg > 0) {
      svg.appendChild(svgEl("circle", {
        cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--blue-700, #2563eb)", "stroke-width": 16,
        "stroke-dasharray": lenPg.toFixed(2) + " " + circ.toFixed(2),
        "stroke-dashoffset": (-lenPel).toFixed(2),
        transform: "rotate(-90 62 62)"
      }));
    }
    if (lenPel > 0) {
      svg.appendChild(svgEl("circle", {
        cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--o)", "stroke-width": 16,
        "stroke-dasharray": lenPel.toFixed(2) + " " + circ.toFixed(2),
        transform: "rotate(-90 62 62)"
      }));
    }

    var ringBox = h("div", { class: "fc-ring-box" },
      svg,
      h("div", { class: "fc-ring-center" },
        h("strong", {}, String(all.length)),
        h("span", {}, "Total")));

    var stCnt = { dilaporkan: 0, dikerjakan: 0, selesai: 0 };
    all.forEach(function (x) { if (x.status in stCnt) stCnt[x.status]++; });
    var leg = h("div", { class: "pr-legend" },
      h("div", { class: "pr-leg-row" },
        h("span", { class: "pr-leg-lbl" }, h("span", { class: "pr-leg-dot", style: "background:var(--o)" }), "Pelaporan"),
        h("strong", { class: "num" }, pel + " (" + Math.round((pel / all.length) * 100) + "%)")),
      h("div", { class: "pr-leg-row" },
        h("span", { class: "pr-leg-lbl" }, h("span", { class: "pr-leg-dot", style: "background:var(--blue-700, #2563eb)" }), "Pengajuan"),
        h("strong", { class: "num" }, pg + " (" + Math.round((pg / all.length) * 100) + "%)")),
      h("div", { class: "pr-leg-row", style: "border-top:1px solid var(--line);padding-top:6px;margin-top:2px;" },
        h("span", { class: "pr-leg-lbl" }, "Diajukan / Dilaporkan"),
        h("strong", { class: "num" }, String(stCnt.dilaporkan))),
      h("div", { class: "pr-leg-row" },
        h("span", { class: "pr-leg-lbl" }, "Dirumuskan / Dikerjakan"),
        h("strong", { class: "num" }, String(stCnt.dikerjakan))),
      h("div", { class: "pr-leg-row" },
        h("span", { class: "pr-leg-lbl" }, "Disetujui / Selesai"),
        h("strong", { class: "num" }, String(stCnt.selesai))));

    var card1 = h("article", { class: "panel fchart-card" },
      h("header", {}, h("div", {}, h("h3", {}, "Statistik pelaporan & pengajuan"), h("span", { class: "hint" }, "Perbandingan jenis & status penanganan"))),
      h("div", { class: "fc-donut-top" }, ringBox, leg));

    var catCounts = {};
    all.forEach(function (x) { catCounts[x.kategori] = (catCounts[x.kategori] || 0) + 1; });
    var cats = LKAT.map(function (c) { return { id: c[0], label: c[1], n: catCounts[c[0]] || 0 }; })
      .filter(function (c) { return c.n > 0; })
      .sort(function (a, b) { return b.n - a.n; });
    var maxCat = cats.length ? cats[0].n : 1;
    var catBox = h("div", { class: "pr-road-list" });
    cats.forEach(function (c) {
      var pct = Math.max(6, Math.round((c.n / maxCat) * 100));
      catBox.append(h("div", { class: "pr-road-item" },
        h("div", { class: "pr-road-head" },
          h("span", { class: "pr-road-name" }, c.label),
          h("span", { class: "pr-road-meta" }, c.n + " kiriman")),
        h("div", { class: "pr-road-track" },
          h("div", { class: "pr-road-fill", style: "width:" + pct + "%;background:var(--o)" }))));
    });

    var card2 = h("article", { class: "panel fchart-card" },
      h("header", {}, h("div", {}, h("h3", {}, "Distribusi per kategori"), h("span", { class: "hint" }, "Topik yang paling banyak dilaporkan / diajukan"))),
      catBox);

    box.append(card1, card2);
  }
  function renderLaporan() {
    var wrap = $("#l-list"), err = $("#l-error");
    wrap.textContent = "";
    $("#l-more-wrap").hidden = true;
    $("#l-chips").hidden = true;
    $("#l-chart").hidden = true;
    if (!sb) { err.hidden = true; wrap.append(h("p", { class: "empty card" }, "Portal belum terhubung ke Supabase. Isi file config.js sesuai panduan di README.")); $("#btn-ladd").hidden = true; return; }
    $("#btn-ladd").hidden = false;
    if (state.lError) { err.textContent = secErr(state.lError, "laporan", "Laporan"); err.hidden = false; return; }
    err.hidden = true;
    if (!state.lLoaded) { wrap.append(h("p", { class: "empty card" }, "Memuat pelaporan & pengajuan...")); return; }
    if (!state.lap.length) { wrap.append(h("p", { class: "empty card" }, "Belum ada pelaporan atau pengajuan. Klik Buat pelaporan / pengajuan untuk mengirim.")); return; }
    renderLapChart();
    $("#l-chips").hidden = false;
    renderLapChips();
    var rows = state.lap.filter(function (r) {
      if (state.lFilter === "all") return true;
      if (state.lFilter === "pelaporan") return !isPengajuan(r);
      if (state.lFilter === "pengajuan") return isPengajuan(r);
      return r.status === state.lFilter;
    });
    if (!rows.length) { wrap.append(h("p", { class: "empty card" }, "Tidak ada pelaporan atau pengajuan dengan filter ini.")); return; }
    var ol = h("ol", { class: "timeline" });
    rows.slice(0, state.lLimit).forEach(function (r) { ol.append(laporEl(r)); });
    wrap.append(ol);
    $("#l-more-wrap").hidden = rows.length <= state.lLimit;
  }

  // ---------- admin: kelola laporan ----------
  async function patchLaporan(r, patch, okMsg) {
    if (state.lSaving || !state.admin) return;
    state.lSaving = true;
    try {
      var res = await sb.from("laporan").update(patch).eq("id", r.id).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw { code: "42501" };
      flashTemp(okMsg, "ok");
      state.lDraft = null;
      await loadLaporan();
    } catch (e) {
      flash(errText(e, "Gagal menyimpan. Coba lagi."), "err");
    } finally { state.lSaving = false; }
  }
  function saveLaporan(r) {
    var d = state.lDraft && state.lDraft.id === r.id ? state.lDraft : { status: r.status, note: r.catatan_pengurus || "" };
    return patchLaporan(r, { status: d.status, catatan_pengurus: d.note.trim() || null }, "Laporan diperbarui.");
  }
  function toggleTampil(r) {
    return patchLaporan(r, { tampil: !r.tampil }, r.tampil ? "Laporan disembunyikan dari warga." : "Laporan ditampilkan kembali.");
  }
  async function deleteLaporan(r) {
    try {
      var res = await sb.from("laporan").delete().eq("id", r.id).select("id");
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw { code: "42501" };
      if (r.foto_path) sb.storage.from(BUCKET).remove([r.foto_path]);
      state.lConfirmDel = null; state.lManage = null; state.lDraft = null;
      flashTemp("Laporan dihapus.", "ok");
      await loadLaporan();
    } catch (e) { flash(errText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }

  // ---------- warga: kirim laporan ----------
  var lPreviewUrl = null;
  function setLPreview(src) {
    var w = $("#l-preview-wrap"), img = $("#l-preview");
    if (lPreviewUrl) { URL.revokeObjectURL(lPreviewUrl); lPreviewUrl = null; }
    if (!src) { img.removeAttribute("src"); w.hidden = true; return; }
    img.src = src; w.hidden = false;
  }
  function syncLFormMode() {
    var isPg = pick("l-jenis") === "pengajuan";
    $("#l-tgl-wrap").hidden = isPg;
    $("#l-judul-lbl").textContent = isPg ? "Alat atau rencana gang yang diajukan" : "Apa yang dilaporkan?";
    $("#l-judul").placeholder = isPg ? "Contoh: Pengajuan 2 lampu sorot & gerobak sampah Gang Mawar" : "Contoh: Lampu jalan mati di depan pos ronda";
    $("#l-lok-lbl").textContent = isPg ? "Gang / tujuan pengajuan" : "Lokasi (gang dan nomor rumah terdekat)";
    $("#l-lokasi").placeholder = isPg ? "Contoh: Inventaris RT 007 / Gang Mawar" : "Contoh: Gang Mawar, depan rumah nomor 7";
    $("#l-isi-lbl").textContent = isPg ? "Rincian kebutuhan & alasan (untuk dirumuskan di rapat RT)" : "Keterangan";
    $("#l-isi").placeholder = isPg ? "Jelaskan alat yang dibutuhkan atau rencana kegiatan/perbaikan gang." : "Ceritakan singkat apa yang terjadi.";
    $("#l-submit").textContent = isPg ? "Kirim pengajuan" : "Kirim pelaporan";
  }
  function resetLForm() {
    $("#lform").reset();
    setPick("l-jenis", "laporan");
    setOptions($("#l-kategori"), LKAT);
    $("#l-tanggal").value = todayISO();
    $("#l-tanggal").max = todayISO();
    $("#l-count").textContent = "0 / 2000";
    setLPreview(null);
    syncLFormMode();
  }
  function openLForm() {
    resetLForm();
    $("#l-msg").textContent = "";
    $("#lPanel").hidden = false;
    $("#lPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#l-judul").focus();
  }
  function closeLForm() { resetLForm(); $("#lPanel").hidden = true; $("#l-msg").textContent = ""; }
  function lastSent() { try { return Number(localStorage.getItem("laporan_terakhir")) || 0; } catch (e) { return 0; } }
  function markSent() { try { localStorage.setItem("laporan_terakhir", String(Date.now())); } catch (e) { /* abaikan */ } }
  async function onLaporSubmit(ev) {
    ev.preventDefault();
    if (state.lSending || !sb) return;
    var msg = $("#l-msg");
    if ($("#l-website").value) { closeLForm(); flashTemp("Laporan terkirim. Terima kasih.", "ok"); return; } // jebakan untuk robot
    var isPg = pick("l-jenis") === "pengajuan";
    var judul = $("#l-judul").value.trim().replace(/\s+/g, " ");
    var lokasi = $("#l-lokasi").value.trim().replace(/\s+/g, " ");
    var tanggal = isPg ? todayISO() : $("#l-tanggal").value;
    var kontak = $("#l-kontak").value.trim();
    if (!judul) { msg.textContent = isPg ? "Isi alat atau rencana gang yang diajukan." : "Isi apa yang dilaporkan."; return; }
    if (!lokasi) { msg.textContent = isPg ? "Isi gang atau tujuan pengajuan." : "Isi lokasi kejadian supaya pengurus mudah menemukannya."; return; }
    if (!isPg && !tanggal) { msg.textContent = "Isi tanggal kejadian."; return; }
    if (!isPg && tanggal > todayISO()) { msg.textContent = "Tanggal kejadian tidak boleh di masa depan."; return; }
    if (kontak && !validPhone(kontak)) { msg.textContent = "Nomor telepon tidak valid. Kosongkan jika tidak ingin dihubungi."; return; }
    if (Date.now() - lastSent() < 60000) { msg.textContent = "Mohon tunggu satu menit sebelum mengirim berikutnya."; return; }
    var file = $("#l-foto").files[0], type = null;
    if (file) {
      type = fileType(file);
      if (!type || type === "application/pdf") { msg.textContent = "Foto harus berformat JPG, PNG, atau WebP. Foto HEIC dari iPhone perlu diubah ke JPG."; return; }
    }
    state.lSending = true;
    var btn = $("#l-submit");
    btn.disabled = true; btn.textContent = "Mengirim..."; msg.textContent = "";
    var uploadedPath = null;
    try {
      var foto = { foto_path: null, foto_tipe: null };
      if (file) {
        var prep = await prepareFile(file, type);
        if (prep.blob.size > 5 * 1024 * 1024) { msg.textContent = "Foto terlalu besar. Pilih foto yang lebih kecil dari 5 MB."; return; }
        uploadedPath = LFOTO_DIR + newId() + "." + TYPE_EXT[prep.type];
        var up = await sb.storage.from(BUCKET).upload(uploadedPath, prep.blob, { contentType: prep.type, upsert: false });
        if (up.error) throw up.error;
        foto = { foto_path: uploadedPath, foto_tipe: prep.type };
      }
      var finalJudul = isPg && !/^\[PENGAJUAN\]/i.test(judul) ? "[PENGAJUAN] " + judul : judul;
      if (finalJudul.length > 120) finalJudul = finalJudul.slice(0, 120);
      var row = Object.assign({
        kategori: $("#l-kategori").value, judul: finalJudul, isi: $("#l-isi").value.replace(/\r\n/g, "\n").trim(),
        lokasi: lokasi, tanggal_kejadian: tanggal,
        nama_pelapor: $("#l-nama").value.trim() || null, kontak_pelapor: kontak || null
      }, foto);
      var r = await sb.from("laporan").insert(row); // tanpa .select(): warga tidak boleh membaca tabel aslinya
      if (r.error) throw r.error;
      uploadedPath = null;
      markSent();
      closeLForm();
      state.lFilter = isPg ? "pengajuan" : "all";
      flashTemp(isPg
        ? "Pengajuan terkirim. Akan dikumpulkan dan dibahas pada rapat RT."
        : "Laporan terkirim. Terima kasih, pengurus akan menindaklanjuti.", "ok");
      await loadLaporan();
    } catch (e) {
      if (uploadedPath) sb.storage.from(BUCKET).remove([uploadedPath]);
      msg.textContent = lErrText(e);
    } finally {
      state.lSending = false;
      btn.disabled = false;
      syncLFormMode();
    }
  }


  // ======================================================================
  // TAHAP 9: PROGRAM KERJA RT (tab Laporan, dikelola Ketua dan Wakil)
  // ======================================================================
  Object.assign(state, { prog: [], prLoaded: false, prError: null, prEdit: null, prConfirmDel: null, prSaving: false });
  var PR_STATUS = {
    rencana: "Direncanakan", berjalan: "Sedang berjalan", hold: "Ditunda (hold)", selesai: "Selesai", batal: "Dibatalkan"
  };
  var PR_ORDER = { berjalan: 0, hold: 1, rencana: 2, selesai: 3, batal: 4 };
  async function loadProgram() {
    if (!sb) return;
    try {
      state.prog = await fetchRows("program_kerja", function (q) { return q.order("updated_at", { ascending: false }); });
      state.prError = null;
    } catch (e) {
      console.error("Gagal memuat program kerja:", e);
      state.prError = e || {};
    }
    state.prLoaded = true;
    renderAll();
  }
  function prSorted(list) {
    return list.slice().sort(function (a, b) {
      var d = (PR_ORDER[a.status] || 0) - (PR_ORDER[b.status] || 0);
      return d || String(b.updated_at).localeCompare(String(a.updated_at));
    });
  }
  function prErrText(e) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205") return "Tabel program kerja belum dibuat. Jalankan supabase-tahap9.sql di SQL Editor Supabase.";
    return "";
  }
  function prCard(p) {
    var pct = Math.max(0, Math.min(100, Number(p.progress) || 0));
    var st = PR_STATUS[p.status] ? p.status : "berjalan";
    var bar = h("div", { class: "prbar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct), "aria-label": "Progress " + p.judul },
      h("span", { class: "prfill", style: "width:" + pct + "%" }));
    var meta = [];
    if (p.target) meta.push("Target selesai: " + dateLabel(p.target));
    if (p.updated_at) meta.push("Diperbarui: " + dateLabel(isoDate(new Date(p.updated_at))));
    var act = null;
    if (state.admin) {
      act = h("div", { class: "rowact left" });
      if (state.prConfirmDel === p.id) {
        act.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { deleteProgram(p); } }, "Ya, hapus"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.prConfirmDel = null; renderProgram(); } }, "Batal"));
      } else {
        act.append(
          h("button", { type: "button", class: "btn ghost small", onclick: function () { openPrForm(p); } }, "Ubah"),
          h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.prConfirmDel = p.id; renderProgram(); } }, "Hapus"));
      }
    }
    return h("article", { class: "prcard s-" + st },
      h("div", { class: "prtop" },
        h("h3", { class: "prtitle" }, p.judul),
        h("span", { class: "prbadge s-" + st }, PR_STATUS[st])),
      p.keterangan ? h("p", { class: "prdesc" }, p.keterangan) : null,
      h("div", { class: "prprog" }, bar, h("strong", { class: "prpct" }, pct + "%")),
      p.kendala ? h("div", { class: "prnote" }, h("span", { class: "prnote-l" }, st === "hold" ? "Alasan ditunda / kendala" : "Kendala / catatan"), h("p", {}, p.kendala)) : null,
      meta.length ? h("p", { class: "prmeta hint" }, meta.join(" · ")) : null,
      act);
  }
  var PR_COLORS = {
    berjalan: "var(--o)",
    rencana: "var(--y)",
    hold: "#8b8579",
    selesai: "var(--in)",
    batal: "var(--out)"
  };
  function renderProgramChart(all) {
    var box = $("#pr-chart");
    box.textContent = "";
    if (!all.length) { box.hidden = true; return; }
    box.hidden = false;

    var cnt = { berjalan: 0, rencana: 0, hold: 0, selesai: 0, batal: 0 };
    var sumPct = 0;
    all.forEach(function (p) {
      var st = PR_STATUS[p.status] ? p.status : "berjalan";
      cnt[st]++;
      sumPct += Math.max(0, Math.min(100, Number(p.progress) || 0));
    });
    var avgPct = Math.round(sumPct / all.length);

    var r = 46, circ = 2 * Math.PI * r, offset = 0;
    var svg = svgEl("svg", { viewBox: "0 0 124 124", width: 124, height: 124, role: "img", "aria-label": "Diagram status perencanaan program RT" });
    svg.appendChild(svgEl("circle", { cx: 62, cy: 62, r: r, fill: "none", stroke: "var(--track)", "stroke-width": 16 }));
    ["berjalan", "rencana", "hold", "selesai", "batal"].forEach(function (st) {
      if (!cnt[st]) return;
      var len = (cnt[st] / all.length) * circ;
      svg.appendChild(svgEl("circle", {
        cx: 62, cy: 62, r: r, fill: "none", stroke: PR_COLORS[st], "stroke-width": 16,
        "stroke-dasharray": len.toFixed(2) + " " + circ.toFixed(2),
        "stroke-dashoffset": (-offset).toFixed(2),
        transform: "rotate(-90 62 62)"
      }));
      offset += len;
    });

    var ringBox = h("div", { class: "fc-ring-box" },
      svg,
      h("div", { class: "fc-ring-center" },
        h("strong", {}, avgPct + "%"),
        h("span", {}, "Rata-rata")));
    var leg = h("div", { class: "pr-legend" });
    ["berjalan", "rencana", "hold", "selesai", "batal"].forEach(function (st) {
      leg.append(h("div", { class: "pr-leg-row" },
        h("span", { class: "pr-leg-lbl" }, h("span", { class: "pr-leg-dot", style: "background:" + PR_COLORS[st] }), PR_STATUS[st]),
        h("strong", { class: "num" }, String(cnt[st]))));
    });

    var card1 = h("article", { class: "panel fchart-card" },
      h("header", {}, h("div", {}, h("h3", {}, "Diagram status perencanaan"), h("span", { class: "hint" }, all.length + " program tercatat"))),
      h("div", { class: "fc-donut-top" }, ringBox, leg));

    var road = h("div", { class: "pr-road-list" });
    all.slice(0, 6).forEach(function (p) {
      var st = PR_STATUS[p.status] ? p.status : "berjalan";
      var pct = Math.max(0, Math.min(100, Number(p.progress) || 0));
      var meta = pct + "%" + (p.target ? " · " + dateLabel(p.target) : "");
      road.append(h("div", { class: "pr-road-item" },
        h("div", { class: "pr-road-head" },
          h("span", { class: "pr-road-name" }, p.judul),
          h("span", { class: "pr-road-meta" }, meta)),
        h("div", { class: "pr-road-track" },
          h("div", { class: "pr-road-fill", style: "width:" + Math.max(3, pct) + "%;background:" + PR_COLORS[st] }))));
    });

    var card2 = h("article", { class: "panel fchart-card" },
      h("header", {}, h("div", {}, h("h3", {}, "Peta progress rencana RT"), h("span", { class: "hint" }, "Capaian tiap program & target selesai"))),
      road);

    box.append(card1, card2);
  }
  // ---------- kalender kegiatan RT ----------
  var calState = { month: null, sel: null };
  function calEventsForMonth(monthKey) {
    var ym = monthKey.slice(0, 7);
    var evs = [];
    (state.peng || []).forEach(function (p) {
      if (p.acara_tanggal && p.acara_tanggal.slice(0, 7) === ym) {
        var meta = [p.acara_jam, p.tempat].filter(Boolean).join(" · ");
        evs.push({ date: p.acara_tanggal, type: "acara", title: p.judul, meta: meta || "Acara / Pengumuman RT" });
      }
    });
    (state.prog || []).forEach(function (p) {
      if (p.target && p.target.slice(0, 7) === ym) {
        var st = PR_STATUS[p.status] || "Sedang berjalan";
        evs.push({ date: p.target, type: "prog", title: p.judul, meta: "Target Program · " + st + " (" + (p.progress || 0) + "%)" });
      }
    });
    [1, 2, 3, 4].forEach(function (k) {
      var d = sabtuKe(monthKey, k);
      if (d.slice(0, 7) === ym) {
        evs.push({ date: d, type: "ronda", title: "Ronda Malam Minggu (Kelompok " + k + ")", meta: "Jadwal Ronda · Sabtu ke-" + k });
      }
    });
    return evs.sort(function (a, b) { return a.date.localeCompare(b.date) || a.type.localeCompare(b.type); });
  }
  function renderKalender() {
    var grid = $("#kal-grid"), ag = $("#kal-agenda");
    if (!grid || !ag) return;
    var today = jakartaToday();
    if (!calState.month) calState.month = monthStart(today);
    if (!calState.sel) calState.sel = today;
    $("#kal-month").textContent = monthLabel(calState.month);

    var evs = calEventsForMonth(calState.month);
    var byDate = {};
    evs.forEach(function (ev) {
      if (!byDate[ev.date]) byDate[ev.date] = [];
      byDate[ev.date].push(ev);
    });

    var p = calState.month.split("-").map(Number);
    var first = new Date(p[0], p[1] - 1, 1);
    var startOffset = (first.getDay() + 6) % 7; // Senin = 0
    var gridStart = new Date(p[0], p[1] - 1, 1 - startOffset);

    grid.textContent = "";
    var curYm = calState.month.slice(0, 7);
    for (var i = 0; i < 42; i++) {
      var d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      var iso = isoDate(d);
      var inMonth = iso.slice(0, 7) === curYm;
      var list = byDate[iso] || [];
      var dots = h("div", { class: "kal-dots" });
      var seenType = {};
      list.forEach(function (ev) {
        if (!seenType[ev.type]) {
          seenType[ev.type] = true;
          dots.append(h("span", { class: "kal-dot " + ev.type }));
        }
      });
      var btn = h("button", {
        type: "button",
        class: "kal-day" + (inMonth ? "" : " out") + (iso === today ? " today" : "") + (iso === calState.sel ? " selected" : ""),
        "aria-label": longDate(iso) + (list.length ? ", " + list.length + " kegiatan" : ""),
        onclick: (function (targetIso, targetMonth) {
          return function () {
            calState.sel = targetIso;
            if (targetIso.slice(0, 7) !== curYm) calState.month = monthStart(targetIso);
            renderKalender();
          };
        })(iso, curYm)
      }, h("span", { class: "kal-num" }, String(d.getDate())), dots);
      grid.append(btn);
    }

    ag.textContent = "";
    var selEvs = byDate[calState.sel] || [];
    ag.append(h("div", { class: "kal-ag-title" }, "Agenda " + longDate(calState.sel)));
    if (!selEvs.length) {
      ag.append(h("p", { class: "hint" }, "Tidak ada kegiatan terjadwal pada tanggal ini."));
    } else {
      var selBox = h("div", { class: "kal-ev-list" });
      selEvs.forEach(function (ev) {
        selBox.append(h("div", { class: "kal-ev " + ev.type },
          h("strong", {}, ev.title),
          h("span", { class: "kal-ev-sub" }, ev.meta)));
      });
      ag.append(selBox);
    }

    ag.append(h("div", { class: "kal-ag-title", style: "margin-top: 6px;" }, "Semua kegiatan " + monthLabel(calState.month).toLowerCase()));
    if (!evs.length) {
      ag.append(h("p", { class: "hint" }, "Belum ada kegiatan pada bulan ini."));
    } else {
      var allBox = h("div", { class: "kal-ev-list" });
      evs.forEach(function (ev) {
        allBox.append(h("button", {
          type: "button",
          class: "kal-ev kal-ev-btn " + ev.type,
          onclick: function () { calState.sel = ev.date; renderKalender(); }
        },
          h("strong", {}, dateLabel(ev.date) + " — " + ev.title),
          h("span", { class: "kal-ev-sub" }, ev.meta)));
      });
      ag.append(allBox);
    }
  }
  function renderProgram() {
    $("#btn-padd").hidden = !state.admin;
    var err = $("#pr-error"), list = $("#pr-list"), sum = $("#pr-summary");
    if (!state.admin && !$("#prPanel").hidden) { resetPrForm(); $("#prPanel").hidden = true; }
    list.textContent = "";
    renderKalender();
    if (state.prError) {
      $("#pr-chart").hidden = true;
      err.textContent = prErrText(state.prError) || ("Program kerja belum bisa dimuat. " + (state.prError.message ? "[" + state.prError.message + "]" : "Periksa koneksi internet."));
      err.hidden = false; sum.textContent = ""; return;
    }
    err.hidden = true;
    if (!state.prLoaded) { $("#pr-chart").hidden = true; sum.textContent = "Memuat program kerja..."; return; }
    var all = prSorted(state.prog);
    renderProgramChart(all);
    if (!all.length) {
      sum.textContent = "";
      list.append(h("p", { class: "hint" }, state.admin ? "Belum ada program kerja. Klik Tambah program untuk menambahkan yang pertama." : "Belum ada program kerja yang dipublikasikan."));
      return;
    }
    var cnt = {};
    all.forEach(function (p) { cnt[p.status] = (cnt[p.status] || 0) + 1; });
    sum.textContent = ["berjalan", "hold", "rencana", "selesai", "batal"].filter(function (k) { return cnt[k]; })
      .map(function (k) { return cnt[k] + " " + PR_STATUS[k].toLowerCase(); }).join(" · ");
    all.forEach(function (p) { list.append(prCard(p)); });
  }
  function resetPrForm() {
    $("#prform").reset();
    state.prEdit = null;
    $("#prform-title").textContent = "Tambah program";
    $("#pr-submit").textContent = "Simpan";
    $("#pr-pval").textContent = "0%";
  }
  function openPrForm(p) {
    // ======================================================================
    resetPrForm();
    $("#pr-msg").textContent = "";
    state.prConfirmDel = null;
    if (p) {
      state.prEdit = p;
      $("#prform-title").textContent = "Ubah program";
      $("#pr-submit").textContent = "Simpan perubahan";
      $("#pr-judul").value = p.judul || "";
      $("#pr-ket").value = p.keterangan || "";
      $("#pr-status").value = p.status || "berjalan";
      $("#pr-target").value = p.target || "";
      $("#pr-progress").value = String(p.progress || 0);
      $("#pr-pval").textContent = (p.progress || 0) + "%";
      $("#pr-kendala").value = p.kendala || "";
    }
    $("#prPanel").hidden = false;
    renderProgram();
    $("#prPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#pr-judul").focus();
  }
  function closePrForm() { resetPrForm(); $("#prPanel").hidden = true; $("#pr-msg").textContent = ""; renderProgram(); }
  async function onProgramSubmit(ev) {
    ev.preventDefault();
    if (state.prSaving || !sb || !state.admin) return;
    var msg = $("#pr-msg");
    var judul = $("#pr-judul").value.trim().replace(/\s+/g, " ");
    if (!judul) { msg.textContent = "Isi nama program."; return; }
    var status = $("#pr-status").value;
    var pct = parseInt($("#pr-progress").value, 10) || 0;
    if (status === "selesai") pct = 100;
    var row = {
      judul: judul,
      keterangan: $("#pr-ket").value.replace(/\r\n/g, "\n").trim(),
      status: status,
      progress: Math.max(0, Math.min(100, pct)),
      kendala: $("#pr-kendala").value.replace(/\r\n/g, "\n").trim() || null,
      target: $("#pr-target").value || null
    };
    state.prSaving = true;
    var btn = $("#pr-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    try {
      var ed = state.prEdit;
      var r = ed ? await sb.from("program_kerja").update(row).eq("id", ed.id).select()
                 : await sb.from("program_kerja").insert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      var wasEdit = !!ed;
      // ======================================================================
    resetPrForm();
      $("#prPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan program tersimpan." : "Program ditambahkan.", "ok");
      await loadProgram();
    } catch (e) {
      msg.textContent = prErrText(e) || errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.prSaving = false;
      btn.disabled = false;
      btn.textContent = state.prEdit ? "Simpan perubahan" : "Simpan";
    }
  }
  async function deleteProgram(p) {
    try {
      var r = await sb.from("program_kerja").delete().eq("id", p.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      state.prConfirmDel = null;
      if (state.prEdit && state.prEdit.id === p.id) closePrForm();
      flashTemp("Program dihapus.", "ok");
      await loadProgram();
    } catch (e) { flash(errText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }


  // ======================================================================
  // TAHAP 10: INVENTARIS RT (semua melihat; pengurus + PIC mengubah)
  // ======================================================================
  Object.assign(state, {
    inv: [], invLoaded: false, invError: null, invEdit: null, invConfirmDel: null, invSaving: false, invQ: "",
    pinjam: [], pjLoaded: false, pjError: null, pjSaving: false, pjFilter: "dipinjam", pjConfirmDel: null
  });
  async function loadInventaris() {
    if (!sb) return;
    try {
      state.inv = await fetchRows("inventaris", function (q) { return q.order("nama", { ascending: true }); });
      state.invError = null;
    } catch (e) {
      console.error("Gagal memuat inventaris:", e);
      state.invError = e || {};
    }
    state.invLoaded = true;
    renderAll();
  }
  async function loadPinjam() {
    if (!sb) return;
    try {
      state.pinjam = await fetchRows("inventaris_pinjam", function (q) { return q.order("created_at", { ascending: false }); });
      state.pjError = null;
    } catch (e) {
      console.error("Gagal memuat peminjaman inventaris:", e);
      state.pjError = e || {};
    }
    state.pjLoaded = true;
    renderAll();
  }
  function borrowedQty(itemId) {
    var sum = 0;
    (state.pinjam || []).forEach(function (p) {
      if (p.inventaris_id === itemId && p.status === "dipinjam") sum += Number(p.jumlah) || 0;
    });
    return sum;
  }
  function availableQty(it) {
    return Math.max(0, (Number(it.jumlah) || 0) - borrowedQty(it.id));
  }
  function ivErrText(e) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205") return "Tabel inventaris belum dibuat. Jalankan supabase-tahap10.sql di SQL Editor Supabase.";
    return "";
  }
  function pjErrText(e, isLoad) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205" || (isLoad && c === "42501")) return "Fitur peminjaman belum siap. Jalankan supabase-inventaris-pinjam.sql di SQL Editor Supabase.";
    if (c === "23514" || c === "42501") return "Data peminjam tidak lengkap atau tidak valid. Pastikan nama, alamat, nomor HP, dan keperluan diisi jelas.";
    return "";
  }
  function ivRow(it) {
    var bor = borrowedQty(it.id);
    var avail = availableQty(it);
    var sat = it.satuan ? " " + it.satuan : "";
    var qty = bor > 0 ? (avail + " / " + it.jumlah + sat) : (String(it.jumlah) + sat);
    var act = h("div", { class: "rowact ivact" });
    if (avail > 0 && sb) {
      act.append(h("button", { type: "button", class: "btn small", onclick: function () { openPjForm(it.id); } }, "Pinjam"));
    }
    if (state.staff) {
      if (state.invConfirmDel === it.id) {
        act.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { deleteInventaris(it); } }, "Ya, hapus"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.invConfirmDel = null; renderInventaris(); } }, "Batal"));
      } else {
        act.append(
          h("button", { type: "button", class: "btn ghost small", onclick: function () { openIvForm(it); } }, "Ubah"),
          h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.invConfirmDel = it.id; renderInventaris(); } }, "Hapus"));
      }
    }
    return h("article", { class: "ivrow" + (avail === 0 ? " zero" : "") },
      h("div", { class: "ivc ivname", "data-l": "Barang" }, it.nama),
      h("div", { class: "ivc ivqty", "data-l": "Tersedia" },
        h("span", { class: "chip" }, qty),
        bor > 0 ? h("span", { class: "iv-borrowed" }, bor + " dipinjam") : null),
      h("div", { class: "ivc ivloc", "data-l": "Disimpan di" }, it.lokasi || "-"),
      h("div", { class: "ivc ivwhen", "data-l": "Diperbarui" }, it.updated_at ? dateLabel(isoDate(new Date(it.updated_at))) : "-"),
      act.childNodes.length ? h("div", { class: "ivc ivactc" }, act) : null);
  }
  function renderInventaris() {
    $("#btn-ivadd").hidden = !state.staff;
    var hasAvail = state.inv.some(function (it) { return availableQty(it) > 0; });
    $("#btn-pjadd").hidden = !sb || !hasAvail;
    var err = $("#iv-error"), list = $("#iv-list"), sum = $("#iv-summary");
    if (!state.staff && !$("#ivPanel").hidden) { resetIvForm(); $("#ivPanel").hidden = true; }
    list.textContent = "";
    if (state.invError) {
      err.textContent = ivErrText(state.invError) || ("Inventaris belum bisa dimuat. " + (state.invError.message ? "[" + state.invError.message + "]" : "Periksa koneksi internet."));
      err.hidden = false; sum.textContent = ""; renderPinjam(); return;
    }
    err.hidden = true;
    if (!state.invLoaded) { sum.textContent = "Memuat inventaris..."; renderPinjam(); return; }
    var q = state.invQ.trim().toLowerCase();
    var all = state.inv.slice().sort(function (a, b) { return ncmp(a.nama, b.nama); });
    var shown = q ? all.filter(function (it) { return (it.nama + " " + (it.lokasi || "")).toLowerCase().indexOf(q) >= 0; }) : all;
    if (!all.length) {
      sum.textContent = "";
      list.append(h("p", { class: "hint" }, state.staff ? "Belum ada barang. Klik Tambah barang untuk menambahkan yang pertama." : "Belum ada data inventaris."));
      renderPinjam();
      return;
    }
    sum.textContent = q ? shown.length + " dari " + all.length + " jenis barang cocok" : all.length + " jenis barang";
    if (!shown.length) { list.append(h("p", { class: "hint" }, "Tidak ada barang yang cocok dengan pencarian.")); renderPinjam(); return; }
    list.append(h("div", { class: "ivhead", "aria-hidden": "true" },
      h("span", {}, "Barang"), h("span", {}, "Tersedia"), h("span", {}, "Disimpan di"), h("span", {}, "Diperbarui"), h("span", {}, "")));
    shown.forEach(function (it) { list.append(ivRow(it)); });
    renderPinjam();
  }
  function resetIvForm() {
    $("#ivform").reset();
    state.invEdit = null;
    $("#ivform-title").textContent = "Tambah barang";
    $("#iv-submit").textContent = "Simpan";
  }
  function openIvForm(it) {
    resetIvForm();
    $("#iv-msg").textContent = "";
    state.invConfirmDel = null;
    if (it) {
      state.invEdit = it;
      $("#ivform-title").textContent = "Ubah barang";
      $("#iv-submit").textContent = "Simpan perubahan";
      $("#iv-nama").value = it.nama || "";
      $("#iv-jumlah").value = String(it.jumlah);
      $("#iv-satuan").value = it.satuan || "";
      $("#iv-lokasi").value = it.lokasi || "";
    }
    $("#ivPanel").hidden = false;
    renderInventaris();
    $("#ivPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#iv-nama").focus();
  }
  function closeIvForm() { resetIvForm(); $("#ivPanel").hidden = true; $("#iv-msg").textContent = ""; renderInventaris(); }
  async function onInventarisSubmit(ev) {
    ev.preventDefault();
    if (state.invSaving || !sb || !state.staff) return;
    var msg = $("#iv-msg");
    var nama = $("#iv-nama").value.trim().replace(/\s+/g, " ");
    if (!nama) { msg.textContent = "Isi nama barang."; return; }
    var raw = $("#iv-jumlah").value.trim();
    var jml = Number(raw);
    if (raw === "" || !isFinite(jml) || jml < 0 || jml > 100000 || Math.floor(jml) !== jml) { msg.textContent = "Jumlah harus bilangan bulat 0 sampai 100000."; return; }
    var row = { nama: nama, jumlah: jml, satuan: $("#iv-satuan").value.trim().replace(/\s+/g, " "), lokasi: $("#iv-lokasi").value.trim().replace(/\s+/g, " ") };
    state.invSaving = true;
    var btn = $("#iv-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    try {
      var ed = state.invEdit;
      var r = ed ? await sb.from("inventaris").update(row).eq("id", ed.id).select()
                 : await sb.from("inventaris").insert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      var wasEdit = !!ed;
      resetIvForm();
      $("#ivPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan barang tersimpan." : "Barang ditambahkan.", "ok");
      await loadInventaris();
    } catch (e) {
      msg.textContent = ivErrText(e) || errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.invSaving = false;
      btn.disabled = false;
      btn.textContent = state.invEdit ? "Simpan perubahan" : "Simpan";
    }
  }
  async function deleteInventaris(it) {
    try {
      var r = await sb.from("inventaris").delete().eq("id", it.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      state.invConfirmDel = null;
      if (state.invEdit && state.invEdit.id === it.id) closeIvForm();
      flashTemp("Barang dihapus.", "ok");
      await loadInventaris();
    } catch (e) { flash(errText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }

  // ---------- peminjaman inventaris ----------
  function resetPjForm() {
    $("#pjform").reset();
    $("#pj-tgl").value = todayISO();
    $("#pj-jumlah").value = "1";
    $("#pj-msg").textContent = "";
  }
  function populatePjItems(preselectId) {
    var sel = $("#pj-item");
    sel.textContent = "";
    var availItems = state.inv.slice().sort(function (a, b) { return ncmp(a.nama, b.nama); })
      .filter(function (it) { return availableQty(it) > 0; });
    availItems.forEach(function (it) {
      var av = availableQty(it);
      var lbl = it.nama + " (tersedia " + av + (it.satuan ? " " + it.satuan : "") + ")";
      sel.append(h("option", { value: it.id }, lbl));
    });
    if (preselectId && availItems.some(function (it) { return it.id === preselectId; })) {
      sel.value = preselectId;
    }
    return availItems.length > 0;
  }
  function openPjForm(preselectId) {
    resetPjForm();
    if (!populatePjItems(preselectId)) {
      flash("Semua barang inventaris sedang kosong atau dipinjam.", "err");
      return;
    }
    $("#pjPanel").hidden = false;
    $("#pjPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#pj-nama").focus();
  }
  function closePjForm() { resetPjForm(); $("#pjPanel").hidden = true; }
  function isAnonText(s) {
    return /^(anonim|anonymous|tanpa\s*nama|tidak\s*ada|warga|user|test|[-_.x]+)$/i.test(String(s || "").trim());
  }
  async function onPinjamSubmit(ev) {
    ev.preventDefault();
    if (state.pjSaving || !sb) return;
    var msg = $("#pj-msg");
    var itemId = $("#pj-item").value;
    var item = state.inv.filter(function (x) { return x.id === itemId; })[0];
    if (!item) { msg.textContent = "Pilih barang yang akan dipinjam."; return; }
    var avail = availableQty(item);
    var jml = Number($("#pj-jumlah").value.trim());
    if (!isFinite(jml) || jml < 1 || Math.floor(jml) !== jml) { msg.textContent = "Jumlah pinjam minimal 1."; return; }
    if (jml > avail) { msg.textContent = "Jumlah melebihi stok tersedia (" + avail + ")."; return; }

    var nama = $("#pj-nama").value.trim().replace(/\s+/g, " ");
    var alamat = $("#pj-alamat").value.trim().replace(/\s+/g, " ");
    var telp = $("#pj-telp").value.trim();
    var keperluan = $("#pj-keperluan").value.trim().replace(/\s+/g, " ");
    var tgl = $("#pj-tgl").value;
    var kembali = $("#pj-kembali").value;

    if (nama.length < 3 || isAnonText(nama)) { msg.textContent = "Nama lengkap peminjam wajib diisi dengan jelas (minimal 3 huruf, tidak boleh anonim)."; $("#pj-nama").focus(); return; }
    if (alamat.length < 3 || isAnonText(alamat)) { msg.textContent = "Alamat / gang & nomor rumah peminjam wajib diisi jelas."; $("#pj-alamat").focus(); return; }
    if (!validPhone(telp) || digits(telp).length < 8) { msg.textContent = "Nomor HP / WhatsApp aktif wajib diisi (minimal 8 digit)."; $("#pj-telp").focus(); return; }
    if (keperluan.length < 3 || isAnonText(keperluan)) { msg.textContent = "Keperluan peminjaman wajib diisi jelas."; $("#pj-keperluan").focus(); return; }
    if (!tgl) { msg.textContent = "Isi tanggal pinjam."; return; }
    if (kembali && kembali < tgl) { msg.textContent = "Rencana tanggal kembali tidak boleh sebelum tanggal pinjam."; return; }

    state.pjSaving = true;
    var btn = $("#pj-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    try {
      var row = {
        inventaris_id: item.id,
        barang_nama: item.nama + (item.satuan ? " (" + item.satuan + ")" : ""),
        jumlah: jml,
        peminjam_nama: nama,
        peminjam_alamat: alamat,
        peminjam_telepon: telp,
        keperluan: keperluan,
        tanggal_pinjam: tgl,
        tanggal_kembali: kembali || null,
        status: "dipinjam"
      };
      var r = await sb.from("inventaris_pinjam").insert(row);
      if (r.error) throw r.error;
      closePjForm();
      state.pjFilter = "dipinjam";
      flashTemp("Peminjaman inventaris tercatat.", "ok");
      await loadPinjam();
    } catch (e) {
      msg.textContent = pjErrText(e) || errText(e, "Gagal mencatat peminjaman. Periksa koneksi lalu coba lagi.");
    } finally {
      state.pjSaving = false;
      btn.disabled = false;
      btn.textContent = "Catat peminjaman";
    }
  }
  async function markKembali(p) {
    if (!state.staff || !sb) return;
    try {
      var r = await sb.from("inventaris_pinjam")
        .update({ status: "kembali", dikembalikan_pada: new Date().toISOString() })
        .eq("id", p.id).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      flashTemp("Barang ditandai sudah dikembalikan.", "ok");
      await loadPinjam();
    } catch (e) { flash(pjErrText(e) || errText(e, "Gagal memperbarui status."), "err"); }
  }
  async function deletePinjam(p) {
    if (!state.staff || !sb) return;
    try {
      var r = await sb.from("inventaris_pinjam").delete().eq("id", p.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      state.pjConfirmDel = null;
      flashTemp("Catatan peminjaman dihapus.", "ok");
      await loadPinjam();
    } catch (e) { flash(pjErrText(e) || errText(e, "Gagal menghapus catatan."), "err"); }
  }
  function renderPinjam() {
    var err = $("#pj-error"), chips = $("#pj-chips"), sum = $("#pj-summary"), list = $("#pj-list");
    chips.textContent = ""; list.textContent = "";
    if (state.pjError) {
      err.textContent = pjErrText(state.pjError, true) || ("Data peminjaman belum bisa dimuat. " + (state.pjError.message || ""));
      err.hidden = false; sum.textContent = ""; return;
    }
    err.hidden = true;
    if (!state.pjLoaded) { sum.textContent = "Memuat data peminjaman..."; return; }
    var counts = {
      dipinjam: state.pinjam.filter(function (p) { return p.status === "dipinjam"; }).length,
      kembali: state.pinjam.filter(function (p) { return p.status === "kembali"; }).length,
      all: state.pinjam.length
    };
    [["dipinjam", "Sedang dipinjam"], ["kembali", "Sudah dikembalikan"], ["all", "Semua"]].forEach(function (f) {
      chips.append(h("button", {
        type: "button", class: "chipbtn", "aria-pressed": String(state.pjFilter === f[0]),
        onclick: function () { state.pjFilter = f[0]; renderPinjam(); }
      }, f[1], h("span", { class: "n" }, String(counts[f[0]]))));
    });
    var rows = state.pinjam.filter(function (p) { return state.pjFilter === "all" || p.status === state.pjFilter; });
    sum.textContent = rows.length ? rows.length + " catatan peminjaman" : "";
    if (!rows.length) {
      list.append(h("p", { class: "hint" }, "Belum ada permintaan peminjaman"));
      return;
    }
    rows.forEach(function (p) {
      var st = p.status === "kembali" ? "kembali" : "dipinjam";
      var wa = waLink(p.peminjam_telepon);
      var act = null;
      if (state.staff) {
        act = h("div", { class: "rowact left" });
        if (st === "dipinjam") {
          act.append(h("button", { type: "button", class: "btn small", onclick: function () { markKembali(p); } }, "Tandai kembali"));
        }
        if (state.pjConfirmDel === p.id) {
          act.append(
            h("button", { type: "button", class: "btn danger small", onclick: function () { deletePinjam(p); } }, "Ya, hapus"),
            h("button", { type: "button", class: "btn ghost small", onclick: function () { state.pjConfirmDel = null; renderPinjam(); } }, "Batal"));
        } else {
          act.append(h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.pjConfirmDel = p.id; renderPinjam(); } }, "Hapus"));
        }
      }
      list.append(h("article", { class: "pjcard " + st },
        h("div", { class: "pjtop" },
          h("span", { class: "pjtitle" }, p.barang_nama + " · " + p.jumlah),
          h("span", { class: "pjbadge " + st }, st === "dipinjam" ? "Sedang dipinjam" : "Dikembalikan")),
        h("div", { class: "pjmeta" },
          h("div", {}, h("span", {}, "Peminjam: "), h("strong", {}, p.peminjam_nama)),
          h("div", {}, h("span", {}, "Alamat: "), h("strong", {}, p.peminjam_alamat)),
          h("div", {}, h("span", {}, "HP/WA: "), wa
            ? h("a", { class: "linkbtn", href: wa, target: "_blank", rel: "noopener" }, p.peminjam_telepon)
            : h("strong", {}, p.peminjam_telepon))),
        h("div", { class: "pjmeta" },
          h("div", {}, h("span", {}, "Keperluan: "), p.keperluan)),
        h("p", { class: "hint" },
          "Dipinjam: " + dateLabel(p.tanggal_pinjam)
          + (p.tanggal_kembali ? " · Rencana kembali: " + dateLabel(p.tanggal_kembali) : "")
          + (p.dikembalikan_pada ? " · Dikembalikan: " + dateLabel(isoDate(new Date(p.dikembalikan_pada))) : "")),
        act));
    });
  }

  function loadTahap3() { loadPengumuman(); loadKontak(); loadLaporan(); loadRonda(); loadIklan(); loadProgram(); loadInventaris(); loadPinjam(); loadKomentar(); loadGaleri(); loadToko(); }
  function tahap3Idle() {
    return $("#aPanel").hidden && $("#kPanel").hidden && $("#lPanel").hidden && $("#prPanel").hidden && $("#ivPanel").hidden && $("#pjPanel").hidden && !state.invSaving && !state.pjSaving && !state.lSending && !state.pSaving && !state.kSaving && !state.prSaving && !state.lManage;
  }

  // ======================================================================
  // TAHAP 4: DAFTAR PENGURUS DAN PERAN (hanya Ketua dan Wakil)
  // ======================================================================
  Object.assign(state, { pgs: [], gLoaded: false, gError: null, gEdit: null, gConfirmDel: null, gSaving: false });
  var PERAN = [["ketua", "Ketua RT"], ["wakil", "Wakil Ketua RT"], ["pic", "PIC (penanggung jawab gang)"], ["ibu", "Ibu RT"]];
  function peranLabel(g) {
    if (g.peran === "ketua") return "Ketua RT";
    if (g.peran === "wakil") return "Wakil Ketua RT";
    if (g.peran === "ibu") return "Ibu RT";
    return "PIC" + (g.gang && g.gang.trim() ? " " + g.gang.trim() : "");
  }
  function clearPengurus() {
    state.pgs = []; state.gLoaded = false; state.gError = null; state.gEdit = null; state.gConfirmDel = null;
    $("#gPanel").hidden = true;
    $("#g-list").textContent = "";
  }
  async function loadPengurus() {
    if (!sb || !state.admin) return;
    try {
      state.pgs = await fetchRows("pengurus", function (q) { return q.order("peran", { ascending: true }).order("email", { ascending: true }); });
      state.gError = null;
    } catch (e) {
      console.error("Gagal memuat pengurus:", e);
      state.gError = e || {};
    }
    state.gLoaded = true;
    renderAll();
  }
  function gErrText(e, fallback) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "P0001" && e.message) return e.message;
    if (c === "23505") return "Email ini sudah terdaftar sebagai pengurus.";
    if (c === "23514") return "Isian tidak sesuai aturan. Periksa email, peran, dan nama gang.";
    return errText(e, fallback);
  }
  function renderPengurus() {
    $("#btn-gadd").hidden = !state.admin;
    if (!state.admin) { if (!$("#gPanel").hidden) { resetGForm(); $("#gPanel").hidden = true; } return; }
    var wrap = $("#g-list"), err = $("#g-error");
    wrap.textContent = "";
    if (state.gError) { err.textContent = secErr(state.gError, "pengurus", "Daftar pengurus").replace("supabase-tahap3.sql", "supabase-tahap4.sql"); err.hidden = false; return; }
    err.hidden = true;
    if (!state.gLoaded) { wrap.append(h("p", { class: "empty card" }, "Memuat daftar pengurus...")); return; }
    if (!state.pgs.length) { wrap.append(h("p", { class: "empty card" }, "Belum ada pengurus.")); return; }
    var me = String(state.email || "").toLowerCase();
    var ul = h("ul", { class: "plain kgrid" });
    state.pgs.forEach(function (g) {
      var self = g.email === me;
      var full = g.peran === "ketua" || g.peran === "wakil";
      var act = h("div", { class: "rowact left" });
      if (state.gConfirmDel === g.email) {
        act.append(
          h("button", { type: "button", class: "btn danger small", onclick: function () { deletePengurus(g); } }, "Ya, hapus akun dari daftar"),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { state.gConfirmDel = null; renderPengurus(); } }, "Batal"));
      } else {
        act.append(h("button", { type: "button", class: "btn ghost small", onclick: function () { openGForm(g); } }, "Ubah"));
        if (!self) act.append(h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.gConfirmDel = g.email; renderPengurus(); } }, "Hapus"));
      }
      var picIco = pengurusIcon(g.peran, g.gang);
      var kmain = h("div", { class: "kmain" },
        h("strong", { class: "kname" }, peranLabel(g)),
        g.nama ? h("span", { class: "kperan" }, g.nama) : null,
        h("span", { class: "hint" }, g.email + (self ? " (Anda)" : "")),
        h("div", { class: "chips" },
          h("span", { class: "chip" + (full ? " alt" : "") }, full ? "Admin penuh" : (g.peran === "pic" ? "Berita, warga, inventaris & ronda" : "Berita, warga & inventaris")),
          g.aktif ? null : h("span", { class: "chip" }, "Nonaktif")));
      ul.append(h("li", { class: "kcard" + (state.gEdit && state.gEdit.email === g.email ? " editing" : "") + (g.aktif ? "" : " ended") },
        picIco ? h("div", { class: "g-card-top" }, h("img", { src: picIco, alt: "Ikon " + (g.gang || "Gang"), class: "g-avatar", loading: "lazy" }), kmain) : kmain,
        act));
    });
    wrap.append(ul);
  }
  function syncGangField() {
    var pic = $("#g-peran").value === "pic";
    $("#g-gang-wrap").hidden = !pic;
  }
  function resetGForm() {
    $("#gform").reset();
    setOptions($("#g-peran"), PERAN);
    state.gEdit = null;
    $("#gform-title").textContent = "Tambah pengurus";
    $("#g-submit").textContent = "Simpan";
    $("#g-email").disabled = false;
    $("#g-aktif").checked = true;
    $("#g-selfnote").hidden = true;
    $("#g-peran").disabled = false; $("#g-aktif").disabled = false;
    syncGangField();
  }
  function openGForm(g) {
    resetGForm();
    $("#g-msg").textContent = "";
    state.gConfirmDel = null;
    if (g) {
      state.gEdit = g;
      $("#gform-title").textContent = "Ubah pengurus";
      $("#g-submit").textContent = "Simpan perubahan";
      $("#g-email").value = g.email; $("#g-email").disabled = true;
      $("#g-nama").value = g.nama || "";
      $("#g-peran").value = g.peran;
      $("#g-gang").value = g.gang || "";
      $("#g-aktif").checked = !!g.aktif;
      if (g.email === String(state.email || "").toLowerCase()) {
        // Akun sendiri: boleh bertukar antara Ketua dan Wakil (keduanya admin penuh),
        // tetapi tidak boleh diturunkan menjadi PIC atau dinonaktifkan.
        setOptions($("#g-peran"), PERAN.slice(0, 2));
        $("#g-peran").value = g.peran;
        $("#g-aktif").disabled = true; $("#g-selfnote").hidden = false;
      }
      syncGangField();
    }
    $("#gPanel").hidden = false;
    renderPengurus();
    $("#gPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    (g ? $("#g-nama") : $("#g-email")).focus();
  }
  function closeGForm() { resetGForm(); $("#gPanel").hidden = true; $("#g-msg").textContent = ""; renderPengurus(); }
  async function onPengurusSubmit(ev) {
    ev.preventDefault();
    if (state.gSaving || !sb || !state.admin) return;
    var msg = $("#g-msg");
    var ed = state.gEdit;
    var email = ed ? ed.email : $("#g-email").value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = "Isi email yang valid."; return; }
    var peran = $("#g-peran").value;
    var isSelf = !!ed && ed.email === String(state.email || "").toLowerCase();
    if (isSelf && peran !== "ketua" && peran !== "wakil") { msg.textContent = "Akun Anda sendiri hanya bisa berperan Ketua RT atau Wakil Ketua RT."; return; }
    var gang = peran === "pic" ? $("#g-gang").value.trim().replace(/\s+/g, " ") : "";
    if (peran === "pic" && !gang) { msg.textContent = "Isi nama gang yang dipegang PIC, misalnya Gang Nuri. Nama ini tampil di setiap postingannya."; return; }
    var row = { nama: $("#g-nama").value.trim().replace(/\s+/g, " ") || null, peran: peran, gang: gang || null, aktif: ed && $("#g-aktif").disabled ? ed.aktif : $("#g-aktif").checked };
    state.gSaving = true;
    var btn = $("#g-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    try {
      var r = ed ? await sb.from("pengurus").update(row).eq("email", ed.email).select()
                 : await sb.from("pengurus").insert(Object.assign({ email: email }, row)).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      var wasEdit = !!ed;
      resetGForm();
      $("#gPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan tersimpan." : "Pengurus ditambahkan. Pastikan akun login-nya sudah dibuat di Supabase.", "ok");
      if (isSelf) await reloadProfil();
      await loadPengurus();
    } catch (e) {
      var c = e && e.code ? String(e.code) : "";
      msg.textContent = (c === "42P01" || c === "PGRST205") ? "Tabel pengurus belum dibuat. Jalankan supabase-tahap4.sql di SQL Editor Supabase."
        : gErrText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.gSaving = false;
      btn.disabled = false;
      btn.textContent = state.gEdit ? "Simpan perubahan" : "Simpan";
    }
  }
  // Setelah peran akun sendiri berubah, muat ulang profil supaya sambutan dan label ikut berubah.
  async function reloadProfil() {
    try {
      if (!sb.auth.getSession) return;
      var r = await sb.auth.getSession();
      await refreshAuth(r && r.data ? r.data.session : null);
    } catch (e) { /* label akan diperbarui saat halaman dimuat ulang */ }
  }
  async function deletePengurus(g) {
    try {
      var r = await sb.from("pengurus").delete().eq("email", g.email).select("email");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      state.gConfirmDel = null;
      if (state.gEdit && state.gEdit.email === g.email) closeGForm();
      flashTemp("Pengurus dihapus dari daftar.", "ok");
      await loadPengurus();
    } catch (e) { flash(gErrText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }

  // ======================================================================
  // TAHAP 5: JADWAL RONDA
  // Warga: tab "Ronda" (jadwal bulan berjalan + status kehadiran).
  // Ketua/Wakil: mencatat kehadiran di tab yang sama, dan menyusun jadwal
  // bulan mana pun lewat tab "Atur Ronda" (seret dan lepas).
  // ======================================================================
  Object.assign(state, {
    rdPub: [], rdJ: [], rdA: [], rdSrc: null, rdLoaded: false, rdError: null, rdSaveErr: "", rdSaving: {},
    pKey: null, pLoadedKey: null, pLoading: false, pError: null, pSaved: {}, pDraft: {}, pSel: {}, pSaving: false,
    pAsk: null, pMsg: "", pQ: ""
  });
  var rSeq = 0, pSeq = 0;
  var RSTAT = [["hadir", "Ronda"], ["tukar", "Tukar"], ["izin", "Izin"], ["tidak", "Tidak ronda"]];

  function jakartaToday() { return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }); }
  function monthStart(iso) { return iso.slice(0, 7) + "-01"; }
  function addMonths(key, n) {
    var p = key.split("-").map(Number), d = new Date(p[0], p[1] - 1 + n, 1);
    return isoDate(d);
  }
  function sabtuKe(key, ke) {
    var p = key.split("-").map(Number), first = new Date(p[0], p[1] - 1, 1);
    var off = (6 - first.getDay() + 7) % 7;
    return isoDate(new Date(p[0], p[1] - 1, 1 + off + 7 * (ke - 1)));
  }
  function rondaErr(e) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205" || c === "42501" || c === "PGRST200") {
      return "Jadwal ronda belum siap. Jalankan supabase-tahap5.sql di SQL Editor Supabase.";
    }
    return "Jadwal ronda belum bisa dimuat. " + (e && e.message ? "[" + (c ? c + ": " : "") + e.message + "]" : "Periksa koneksi internet.");
  }
  function pName(w) { return w ? w.nama : "(warga dihapus)"; }

  // ---------- tab Ronda ----------
  async function loadRonda() {
    if (!sb) return;
    var my = ++rSeq, admin = canAturRonda(), key = monthStart(jakartaToday());
    try {
      if (admin) {
        var dates = [1, 2, 3, 4].map(function (k) { return sabtuKe(key, k); });
        var a = await sb.from("ronda_jadwal").select("*").eq("bulan", key);
        if (a.error) throw a.error;
        var b = await sb.from("ronda_absen").select("*").gte("tanggal", dates[0]).lte("tanggal", dates[3]);
        if (b.error) throw b.error;
        if (my !== rSeq) return;
        state.rdJ = a.data || []; state.rdA = b.data || []; state.rdPub = [];
      } else {
        var r = await sb.from("ronda_publik").select("*").order("tanggal", { ascending: true }).order("nama", { ascending: true });
        if (r.error) throw r.error;
        if (my !== rSeq) return;
        state.rdPub = r.data || []; state.rdJ = []; state.rdA = [];
      }
      state.rdSrc = admin ? "admin" : "publik";
      state.rdError = null;
    } catch (e) {
      if (my !== rSeq) return;
      console.error("Gagal memuat jadwal ronda:", e);
      state.rdError = e || {};
    }
    state.rdLoaded = true;
    renderAll();
  }
  function clearRondaAdmin() {
    state.pKey = null; state.pLoadedKey = null; state.pSaved = {}; state.pDraft = {}; state.pSel = {};
    state.pAsk = null; state.pMsg = ""; state.pError = null;
    if (state.rdSrc === "admin") { state.rdJ = []; state.rdA = []; state.rdSrc = null; state.rdLoaded = false; }
  }
  function rondaRows() {
    var key = monthStart(jakartaToday());
    if (canAturRonda() && state.rdSrc === "admin") {
      var byId = {}; state.warga.forEach(function (w) { byId[w.id] = w; });
      var ab = {}; state.rdA.forEach(function (x) { ab[x.tanggal + "|" + x.warga_id] = x; });
      return state.rdJ.map(function (j) {
        var w = byId[j.warga_id], tgl = sabtuKe(key, j.kelompok), x = ab[tgl + "|" + j.warga_id];
        return { id: j.warga_id, kelompok: j.kelompok, tanggal: tgl, nama: pName(w), gang: w ? w.gang : "", no_rumah: w ? w.no_rumah : "",
          status: x ? x.status : "", catatan: x ? (x.catatan || "") : "" };
      });
    }
    return state.rdPub.map(function (p) {
      return { id: null, kelompok: p.kelompok, tanggal: p.tanggal, nama: p.nama, no_rumah: p.no_rumah, status: p.status || "", catatan: p.catatan || "" };
    });
  }
  async function saveAbsen(row, status, catatan, card) {
    var k = row.tanggal + "|" + row.id;
    if (state.rdSaving[k]) return;
    state.rdSaving[k] = true;
    try {
      var res;
      if (!status) {
        res = await sb.from("ronda_absen").delete().eq("tanggal", row.tanggal).eq("warga_id", row.id);
      } else {
        res = await sb.from("ronda_absen").upsert({ tanggal: row.tanggal, warga_id: row.id, status: status, catatan: catatan ? catatan.slice(0, 120) : null, dicatat_pada: new Date().toISOString() }, { onConflict: "tanggal,warga_id" });
      }
      if (res.error) throw res.error;
      state.rdA = state.rdA.filter(function (x) { return !(x.tanggal === row.tanggal && x.warga_id === row.id); });
      if (status) state.rdA.push({ tanggal: row.tanggal, warga_id: row.id, status: status, catatan: catatan || null });
      state.wgRdA = state.wgRdA.filter(function (x) { return !(x.tanggal === row.tanggal && x.warga_id === row.id); });
      if (status) state.wgRdA.push({ tanggal: row.tanggal, warga_id: row.id, status: status, catatan: catatan || null });
      state.rdSaveErr = "";
    } catch (e) {
      console.error("Gagal menyimpan kehadiran:", e);
      state.rdSaveErr = "Kehadiran belum tersimpan. " + errText(e, "Periksa koneksi lalu coba lagi.");
    } finally {
      delete state.rdSaving[k];
      renderAll();
    }
  }
  function renderRonda() {
    var grid = $("#r-grid"), err = $("#r-error");
    var key = monthStart(jakartaToday());
    $("#r-title").textContent = "Jadwal ronda " + monthLabel(key);
    grid.textContent = "";
    $("#r-legend").hidden = true;
    if (state.rdError) { err.textContent = rondaErr(state.rdError); err.hidden = false; return; }
    err.textContent = state.rdSaveErr || ""; err.hidden = !state.rdSaveErr;
    if (!state.rdLoaded) { grid.append(h("p", { class: "empty card" }, "Memuat jadwal ronda...")); return; }
    var rows = rondaRows();
    if (!rows.length) {
      grid.append(h("p", { class: "empty card" }, canAturRonda()
        ? "Jadwal bulan ini belum disusun. Buka tab Atur Ronda untuk menyusunnya."
        : "Jadwal ronda bulan ini belum disusun oleh pengurus."));
      return;
    }
    $("#r-legend").hidden = false;
    var today = jakartaToday(), nextDone = false;
    [1, 2, 3, 4].forEach(function (k) {
      var tgl = sabtuKe(key, k);
      var list = rows.filter(function (r) { return r.kelompok === k; }).sort(function (a, b) { return ncmp(a.nama, b.nama); });
      var past = tgl < today, isNext = !past && !nextDone;
      if (isNext) nextDone = true;
      var cnt = {}; list.forEach(function (r) { if (r.status) cnt[r.status] = (cnt[r.status] || 0) + 1; });
      var sum = RSTAT.filter(function (s) { return cnt[s[0]]; }).map(function (s) { return s[1] + " " + cnt[s[0]]; }).join(" · ");
      var card = h("section", { class: "rcard" + (isNext ? " next" : "") + (past ? " past" : ""), "data-k": String(k) },
        h("header", { class: "rhead" },
          h("div", {}, h("h3", {}, "Kelompok " + k), h("p", { class: "hint" }, longDate(tgl))),
          isNext ? h("span", { class: "chip" }, "Berikutnya") : (past ? h("span", { class: "chip alt" }, "Sudah lewat") : null)),
        sum ? h("p", { class: "rsum" }, sum) : null);
      if (!list.length) card.append(h("p", { class: "empty" }, "Belum ada anggota."));
      var ul = h("ul", { class: "plain rlist" });
      list.forEach(function (r) {
        var li = h("li", { class: "rrow" },
          h("div", { class: "rwho" }, h("strong", {}, r.nama), h("span", { class: "sub2" }, r.no_rumah ? "No. " + r.no_rumah : "")));
        if (canAturRonda() && r.id && (!isPicLocked() || sameGang(r.gang, picGang()))) {
          var sel = h("select", { "aria-label": "Status " + r.nama, class: "rsel st-" + (r.status || "none") },
            h("option", { value: "" }, "Belum dicatat"),
            RSTAT.map(function (s) { return h("option", { value: s[0] }, s[1]); }));
          sel.value = r.status || "";
          var note = h("input", { type: "text", maxlength: "120", class: "rnote", "aria-label": "Catatan untuk " + r.nama, placeholder: "Catatan (misal: tukar dengan Pak Budi)" });
          note.value = r.catatan || "";
          if (state.rdSaving[r.tanggal + "|" + r.id]) { sel.disabled = true; note.disabled = true; }
          sel.addEventListener("change", function () { saveAbsen(r, sel.value, note.value.trim()); });
          note.addEventListener("change", function () { if (sel.value) saveAbsen(r, sel.value, note.value.trim()); });
          li.append(h("div", { class: "rctl" }, sel, note));
        } else {
          li.append(h("div", { class: "rctl" },
            r.status ? h("span", { class: "rstat st-" + r.status }, (RSTAT.filter(function (s) { return s[0] === r.status; })[0] || ["", r.status])[1]) : null,
            r.catatan ? h("span", { class: "sub2" }, r.catatan) : null));
        }
        ul.append(li);
      });
      card.append(ul);
      grid.append(card);
    });
  }

  // ---------- tab Atur Ronda ----------
  function pEligible() {
    var lockG = picGang();
    return state.warga.filter(function (w) { return ikutRonda(w) && (!lockG || sameGang(w.gang, lockG)); });
  }
  function pCopy(o) { var c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }
  function pDirty() {
    var a = state.pSaved, b = state.pDraft, k;
    for (k in a) if (b[k] !== a[k]) return true;
    for (k in b) if (a[k] !== b[k]) return true;
    return false;
  }
  function pSelIds() { return Object.keys(state.pSel).filter(function (k) { return state.pSel[k]; }); }
  async function loadAtur() {
    if (!sb || !canAturRonda() || state.pLoading) return;
    var my = ++pSeq, key = state.pKey;
    state.pLoading = true;
    try {
      var r = await sb.from("ronda_jadwal").select("*").eq("bulan", key);
      if (r.error) throw r.error;
      if (my !== pSeq) return;
      var m = {}; (r.data || []).forEach(function (j) { m[j.warga_id] = j.kelompok; });
      state.pSaved = m; state.pDraft = pCopy(m); state.pSel = {}; state.pError = null; state.pAsk = null;
    } catch (e) {
      if (my !== pSeq) return;
      console.error("Gagal memuat jadwal ronda:", e);
      state.pError = e || {};
    }
    state.pLoading = false;
    state.pLoadedKey = key;
    renderAll();
  }
  function pMove(ids, k) {
    ids.forEach(function (id) { if (k) state.pDraft[id] = k; else delete state.pDraft[id]; });
    state.pSel = {}; state.pAsk = null; state.pMsg = "";
    renderAtur();
  }
  function pSizes() { var s = [0, 0, 0, 0, 0]; pEligible().forEach(function (w) { var k = state.pDraft[w.id]; if (k) s[k]++; }); return s; }
  function pFill() {
    var s = pSizes(), n = 0;
    pEligible().filter(function (w) { return !state.pDraft[w.id]; })
      .sort(function (a, b) { return ncmp(a.gang, b.gang) || ncmp(a.no_rumah, b.no_rumah) || ncmp(a.nama, b.nama); })
      .forEach(function (w) {
        var best = 1; for (var k = 2; k <= 4; k++) if (s[k] < s[best]) best = k;
        state.pDraft[w.id] = best; s[best]++; n++;
      });
    return n;
  }
  function pAuto() {
    state.pDraft = {};
    pEligible().sort(function (a, b) { return ncmp(a.gang, b.gang) || ncmp(a.no_rumah, b.no_rumah) || ncmp(a.nama, b.nama); })
      .forEach(function (w, i) { state.pDraft[w.id] = (i % 4) + 1; });
  }
  async function pCopyPrev() {
    var r = await sb.from("ronda_jadwal").select("*").eq("bulan", addMonths(state.pKey, -1));
    if (r.error) throw r.error;
    var elig = {}; pEligible().forEach(function (w) { elig[w.id] = true; });
    var d = {}, n = 0;
    (r.data || []).forEach(function (j) { if (elig[j.warga_id]) { d[j.warga_id] = (j.kelompok % 4) + 1; n++; } });
    state.pDraft = d;
    return n;
  }
  async function pSave() {
    if (state.pSaving || !pDirty()) return;
    state.pSaving = true; state.pMsg = ""; renderAtur();
    var key = state.pKey, up = [], del = [];
    var allowedIds = {};
    pEligible().forEach(function (w) { allowedIds[w.id] = true; });
    Object.keys(state.pDraft).forEach(function (id) {
      if (isPicLocked() && !allowedIds[id]) return;
      if (state.pSaved[id] !== state.pDraft[id]) up.push({ bulan: key, warga_id: id, kelompok: state.pDraft[id] });
    });
    Object.keys(state.pSaved).forEach(function (id) {
      if (isPicLocked() && !allowedIds[id]) return;
      if (!state.pDraft[id]) del.push(id);
    });
    try {
      if (up.length) { var a = await sb.from("ronda_jadwal").upsert(up, { onConflict: "bulan,warga_id" }); if (a.error) throw a.error; }
      if (del.length) { var b = await sb.from("ronda_jadwal").delete().eq("bulan", key).in("warga_id", del); if (b.error) throw b.error; }
      state.pSaved = pCopy(state.pDraft);
      state.pMsg = "Jadwal " + monthLabel(key) + " tersimpan.";
      state.pError = null;
      loadRonda();
    } catch (e) {
      console.error("Gagal menyimpan jadwal ronda:", e);
      state.pMsg = "Jadwal belum tersimpan. " + errText(e, "Periksa koneksi lalu coba lagi.");
    }
    state.pSaving = false;
    renderAtur();
  }
  function pChip(w) {
    var id = w.id, k = state.pDraft[id] || 0, moved = (state.pSaved[id] || 0) !== k, on = !!state.pSel[id];
    var c = h("div", {
      class: "pchip" + (on ? " sel" : "") + (moved ? " moved" : ""), role: "button", tabindex: "0", draggable: "true",
      "aria-pressed": String(on), "data-id": id,
      "aria-label": w.nama + ", rumah " + (w.no_rumah || "-") + ", " + (k ? "kelompok " + k : "belum dijadwalkan")
    },
      h("strong", {}, w.nama),
      h("span", { class: "sub2" }, (w.gang ? w.gang + " · " : "") + "No. " + (w.no_rumah || "-")));
    function toggle() { state.pSel[id] = !state.pSel[id]; renderAtur(); }
    c.addEventListener("click", toggle);
    c.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } });
    c.addEventListener("dragstart", function (ev) {
      var ids = state.pSel[id] ? pSelIds() : [id];
      ev.dataTransfer.setData("text/plain", JSON.stringify(ids));
      ev.dataTransfer.effectAllowed = "move";
      c.classList.add("drag");
    });
    c.addEventListener("dragend", function () { c.classList.remove("drag"); Array.prototype.forEach.call(document.querySelectorAll(".bcol.over"), function (x) { x.classList.remove("over"); }); });
    return c;
  }
  function renderAtur() {
    if (!canAturRonda()) return;
    if (!state.pKey) state.pKey = addMonths(monthStart(jakartaToday()), 1);
    var err = $("#p-error"), board = $("#p-board"), note = $("#p-notice");
    $("#p-month").textContent = monthLabel(state.pKey);
    var cur = monthStart(jakartaToday());
    var busy = state.pSaving || state.pLoading;
    board.textContent = "";
    if (state.pLoadedKey !== state.pKey && !state.pLoading && !state.pError) { loadAtur(); }
    var bad = state.pError ? rondaErr(state.pError)
      : (state.wLoaded && state.warga.length && !("jenis_kelamin" in state.warga[0]) ? "Kolom jenis kelamin dan kepala keluarga belum ada. Jalankan supabase-tahap5.sql di SQL Editor Supabase." : "");
    err.textContent = bad; err.hidden = !bad;
    var msg = state.pMsg || (state.pKey === cur ? "Ini bulan yang sedang berjalan: perubahan langsung terlihat oleh warga." : (state.pKey < cur ? "Ini bulan yang sudah lewat." : ""));
    note.textContent = msg; note.hidden = !msg;
    var dirty = pDirty(), n = pSelIds().length;
    $("#p-save").disabled = !dirty || busy || !!bad;
    $("#p-save").textContent = state.pSaving ? "Menyimpan..." : "Simpan jadwal";
    $("#p-reset").hidden = !dirty;
    ["#p-auto", "#p-fill", "#p-copy"].forEach(function (s) { $(s).disabled = busy || !!bad; });
    $("#p-auto").textContent = state.pAsk === "auto" ? "Yakin? Klik lagi untuk menimpa" : "Susun otomatis";
    $("#p-copy").textContent = state.pAsk === "copy" ? "Yakin? Klik lagi untuk menimpa" : "Salin dan putar dari bulan lalu";
    var cf = $("#p-confirm"); cf.hidden = !state.pAsk;
    cf.textContent = state.pAsk ? "Susunan yang sekarang di layar akan diganti (belum disimpan sampai Anda menekan Simpan jadwal)." : "";
    if (bad) { $("#p-status").textContent = ""; return; }
    if (!state.wLoaded || state.pLoadedKey !== state.pKey) { $("#p-status").textContent = "Memuat..."; return; }
    var elig = pEligible(), q = (state.pQ || "").toLowerCase();
    var unk = state.warga.filter(function (w) { var a = ageOf(w.tanggal_lahir); return w.status_mukim === "mukim" && a != null && a >= 18 && !w.jenis_kelamin && !w.kepala_keluarga; }).length;
    var sizes = pSizes(), un = elig.length - sizes[1] - sizes[2] - sizes[3] - sizes[4];
    $("#p-status").textContent = elig.length + " warga ikut jadwal ronda · " + un + " belum dijadwalkan" + (n ? " · " + n + " dipilih" : "") +
      (unk ? " · " + unk + " warga mukim dewasa belum diisi jenis kelaminnya di Data Warga" : "") +
      (dirty ? " · ada perubahan yang belum disimpan" : "");
    // jadwal lama untuk warga yang tidak lagi ikut ronda tetap ditampilkan agar bisa dirapikan
    var byId = {}; state.warga.forEach(function (w) { byId[w.id] = w; });
    var people = elig.slice();
    Object.keys(state.pDraft).forEach(function (id) { if (byId[id] && !ikutRonda(byId[id])) people.push(byId[id]); });
    var cols = [[0, "Belum dijadwalkan", ""], [1, "Kelompok 1", sabtuKe(state.pKey, 1)], [2, "Kelompok 2", sabtuKe(state.pKey, 2)],
      [3, "Kelompok 3", sabtuKe(state.pKey, 3)], [4, "Kelompok 4", sabtuKe(state.pKey, 4)]];
    cols.forEach(function (c) {
      var k = c[0];
      var mem = people.filter(function (w) { return (state.pDraft[w.id] || 0) === k; })
        .sort(function (a, b) { return ncmp(a.gang, b.gang) || ncmp(a.no_rumah, b.no_rumah) || ncmp(a.nama, b.nama); });
      var col = h("section", { class: "bcol" + (k ? "" : " unassigned"), "data-k": String(k), "aria-label": c[1] },
        h("header", {}, h("h3", {}, c[1]), h("span", { class: "chip" }, String(mem.length))),
        c[2] ? h("p", { class: "hint" }, "Sabtu ke-" + k + ": " + longDate(c[2])) : h("p", { class: "hint" }, "Tidak ikut ronda bulan ini"));
      if (n) col.append(h("button", { type: "button", class: "btn small ghost", onclick: function () { pMove(pSelIds(), k); } },
        k ? "Pindahkan " + n + " ke sini" : "Keluarkan " + n + " dari jadwal"));
      var body = h("div", { class: "bbody" });
      mem.forEach(function (w) {
        var chip = pChip(w);
        if (q && (w.nama + " " + (w.no_rumah || "") + " " + (w.gang || "")).toLowerCase().indexOf(q) < 0) chip.hidden = true;
        body.append(chip);
      });
      if (!mem.length) body.append(h("p", { class: "empty" }, k ? "Seret nama ke sini" : "Semua sudah dijadwalkan"));
      col.append(body);
      col.addEventListener("dragover", function (ev) { ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; col.classList.add("over"); });
      col.addEventListener("dragleave", function (ev) { if (!col.contains(ev.relatedTarget)) col.classList.remove("over"); });
      col.addEventListener("drop", function (ev) {
        ev.preventDefault(); col.classList.remove("over");
        var ids = [];
        try { ids = JSON.parse(ev.dataTransfer.getData("text/plain") || "[]"); } catch (e) { ids = []; }
        if (Array.isArray(ids) && ids.length) pMove(ids.filter(function (x) { return typeof x === "string"; }), k);
      });
      board.append(col);
    });
  }
  function pShift(n) {
    if (pDirty()) { state.pMsg = "Simpan atau batalkan perubahan dulu sebelum pindah bulan."; renderAtur(); return; }
    state.pKey = addMonths(state.pKey, n); state.pMsg = ""; state.pSel = {}; state.pAsk = null; state.pError = null;
    renderAtur();
  }
  async function pAction(kind) {
    var has = Object.keys(state.pDraft).length > 0;
    if (has && state.pAsk !== kind) { state.pAsk = kind; renderAtur(); return; }
    state.pAsk = null; state.pSel = {};
    try {
      if (kind === "auto") { pAuto(); state.pMsg = "Disusun otomatis: warga dibagi rata, anggota satu rumah diusahakan beda kelompok."; }
      else if (kind === "fill") { var n = pFill(); state.pMsg = n ? n + " warga dimasukkan ke kelompok yang paling sedikit." : "Semua warga yang ikut ronda sudah dijadwalkan."; }
      else if (kind === "copy") {
        var c = await pCopyPrev();
        if (!c) { state.pMsg = "Bulan lalu belum ada jadwal untuk disalin."; }
        else { var f = pFill(); state.pMsg = c + " warga disalin dari bulan lalu dengan kelompok digeser satu" + (f ? ", " + f + " warga baru ditambahkan." : "."); }
      }
    } catch (e) { state.pMsg = "Gagal menyalin jadwal bulan lalu. " + errText(e, "Coba lagi."); }
    renderAtur();
  }

  // ======================================================================
  // TAHAP 7: IKLAN WARGA (UMKM warga RT)
  // Warga membaca tampilan iklan_publik; Ketua dan Wakil mengelola di tab Iklan.
  // Statistik hanya tiga angka: tayangan, klik iklan, klik hubungi penjual.
  // ======================================================================
  Object.assign(state, {
    iklan: [], iLoaded: false, iError: null,
    iAdm: [], iStat: {}, iAdmLoaded: false, iAdmError: null, iEdit: null, iSaving: false, iConfirmDel: null, iEndTouched: false
  });
  var IKLAN_DIR = "iklan/";
  var IPOSISI = [["semua", "Beranda dan Kontak Penting"], ["beranda", "Hanya di antara berita (Beranda)"], ["info", "Hanya di Kontak Penting"]];
  var adSeen = {}, adObs = null, adOrder = [], adSig = "";

  function iklanErr(e, what) {
    var c = e && e.code ? String(e.code) : "";
    if (c === "42P01" || c === "PGRST205" || c === "42501" || c === "PGRST202" || c === "PGRST200") {
      return "Fitur iklan belum siap. Jalankan supabase-tahap7.sql di SQL Editor Supabase.";
    }
    return what + " belum bisa dimuat. " + (e && e.message ? "[" + (c ? c + ": " : "") + e.message + "]" : "Periksa koneksi internet.");
  }
  async function loadIklan() {
    if (!sb) return;
    try {
      var r = await sb.from("iklan_publik").select("*");
      if (r.error) throw r.error;
      state.iklan = r.data || [];
      state.iError = null;
    } catch (e) {
      console.error("Gagal memuat iklan:", e);
      state.iError = e || {};
      state.iklan = [];
    }
    state.iLoaded = true;
    renderAll();
  }
  // Urutan acak: dikocok setiap kali daftar iklan berubah atau halaman dibuka ulang,
  // jadi iklan yang tampil pertama berbeda-beda dan tidak itu-itu saja.
  function adPool(pos) {
    var sig = state.iklan.map(function (a) { return a.id; }).sort().join(",");
    if (sig !== adSig) {
      adSig = sig;
      adOrder = state.iklan.map(function (a) { return a.id; });
      for (var i = adOrder.length - 1; i > 0; i--) { var j = rnd(i + 1), t = adOrder[i]; adOrder[i] = adOrder[j]; adOrder[j] = t; }
    }
    var byId = {}; state.iklan.forEach(function (a) { byId[a.id] = a; });
    return adOrder.map(function (id) { return byId[id]; }).filter(function (a) { return a && (a.posisi === pos || a.posisi === "semua"); });
  }
  function adCatat(id, jenis) {
    if (!sb || state.staff) return; // tampilan pengurus tidak menambah hitungan
    try { Promise.resolve(sb.rpc("iklan_catat", { p_id: id, p_jenis: jenis })).catch(function () {}); } catch (e) { /* abaikan */ }
  }
  function adReset() { if (adObs) { adObs.disconnect(); adObs = null; } }
  // Tayangan dihitung bila iklan terlihat minimal 50% selama 1 detik, paling banyak sekali per kunjungan.
  function adWatch(el, id) {
    if (state.staff || adSeen[id + ":t"] || !("IntersectionObserver" in window)) return;
    if (!adObs) {
      adObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          var node = en.target, aid = node.getAttribute("data-ad");
          if (en.isIntersecting && en.intersectionRatio >= 0.5) {
            if (node._adt) return;
            node._adt = setTimeout(function () {
              node._adt = null;
              if (adSeen[aid + ":t"]) return;
              adSeen[aid + ":t"] = true;
              adCatat(aid, "tayang");
              if (adObs) adObs.unobserve(node);
            }, 1000);
          } else if (node._adt) { clearTimeout(node._adt); node._adt = null; }
        });
      }, { threshold: [0, 0.5, 1] });
    }
    adObs.observe(el);
  }
  function adMedia(a, cls) {
    var box = h("div", { class: cls + " tone" + avatarTone(a.nama_usaha) });
    box.append(h("span", { class: "adini", "aria-hidden": "true" }, inisial(a.nama_usaha)));
    if (a.foto_path) {
      var img = h("img", { src: proofUrl(a.foto_path), alt: "Foto " + a.nama_usaha, loading: "lazy", decoding: "async" });
      img.addEventListener("error", function () { img.remove(); });
      box.append(img);
    }
    return box;
  }
  function adEl(a) {
    var wa = waLink(a.whatsapp);
    var desc = h("p", { class: "addesc clamp" }, a.deskripsi || "");
    var more = a.deskripsi && a.deskripsi.length > 90
      ? h("button", { type: "button", class: "linkbtn more", "aria-expanded": "false" }, "Lihat detail") : null;
    var media = adMedia(a, "admedia");
    function open() {
      var on = desc.classList.toggle("clamp") === false;
      if (more) { more.textContent = on ? "Tutup" : "Lihat detail"; more.setAttribute("aria-expanded", String(on)); }
      card.classList.toggle("open", on);
      if (on && !adSeen[a.id + ":k"]) { adSeen[a.id + ":k"] = true; adCatat(a.id, "klik"); }
    }
    if (more) more.addEventListener("click", open);
    media.addEventListener("click", function () {
      if (!adSeen[a.id + ":k"]) { adSeen[a.id + ":k"] = true; adCatat(a.id, "klik"); }
      media.classList.toggle("zoom");
    });
    var btn = null;
    if (wa) {
      btn = h("a", {
        class: "btn small adwa", href: wa + "?text=" + encodeURIComponent("Halo, saya lihat iklan " + a.nama_usaha + " di Portal RT 007/016."),
        target: "_blank", rel: "noopener", "aria-label": "Hubungi penjual " + a.nama_usaha + " lewat WhatsApp"
      });
      var ic = h("span", { class: "ico", "aria-hidden": "true" }); ic.innerHTML = ICON_WA;
      btn.append(ic, "Hubungi penjual");
      btn.addEventListener("click", function () { adCatat(a.id, "wa"); });
    }
    var card = h("article", { class: "adcard", "data-ad": a.id, "aria-label": "Iklan warga: " + a.nama_usaha },
      media,
      h("div", { class: "adbody" },
        h("span", { class: "adlabel" }, "Iklan warga"),
        h("h3", {}, a.nama_usaha), desc, more, btn));
    adWatch(card, a.id);
    return card;
  }
  // Beranda: iklan disisipkan setelah berita ke-2, ke-6, ke-10 (paling banyak 3), berganti acak.
  function adsInTimeline(ol, items) {
    var pool = adPool("beranda");
    if (!pool.length || !items.length) return;
    var slots = [], n = 0, posts = items.length;
    for (var p = 2; p <= posts && slots.length < 3; p += 4) slots.push(p);
    if (!slots.length) slots.push(posts);
    var shown = {};
    slots.forEach(function (after, k) {
      var a = pool[k % pool.length];
      if (shown[a.id]) return;
      shown[a.id] = true;
      var li = items[after - 1];
      if (li && li.parentNode === ol) li.after(h("li", { class: "adslot" }, adEl(a)));
    });
  }
  function renderInfoAds() {
    var box = $("#k-ads");
    box.textContent = "";
    var pool = adPool("info").slice(0, 2);
    if (!pool.length || state.kError) return;
    var wrap = h("section", { class: "kgroup" },
      h("h3", {}, "Usaha warga"),
      h("p", { class: "hint" }, "Iklan usaha tetangga RT 007/016."));
    var ul = h("div", { class: "adgrid" });
    pool.forEach(function (a) { ul.append(adEl(a)); });
    wrap.append(ul);
    box.append(wrap);
  }

  // ---------- tab Iklan (Ketua dan Wakil) ----------
  function iStatus(a) {
    var t = jakartaToday();
    if (!a.aktif) return ["Nonaktif", "off"];
    if (!a.dibayar) return ["Belum dibayar", "st-dilaporkan"];
    if (t < a.mulai) return ["Belum mulai", "st-dikerjakan"];
    if (t > a.berakhir) return ["Berakhir", "off"];
    return ["Tayang", "st-selesai"];
  }
  function clearIklanAdmin() {
    state.iAdm = []; state.iStat = {}; state.iAdmLoaded = false; state.iAdmError = null; state.iEdit = null; state.iConfirmDel = null;
    $("#iPanel").hidden = true; $("#i-list").textContent = "";
  }
  async function loadIklanAdmin() {
    if (!sb || !state.admin) return;
    try {
      state.iAdm = await fetchRows("iklan", function (q) { return q.order("mulai", { ascending: false }).order("created_at", { ascending: false }); });
      var s = await sb.rpc("iklan_ringkasan");
      if (s.error) throw s.error;
      var m = {}; (s.data || []).forEach(function (x) { m[x.iklan_id] = x; });
      state.iStat = m;
      state.iAdmError = null;
    } catch (e) {
      console.error("Gagal memuat daftar iklan:", e);
      state.iAdmError = e || {};
    }
    state.iAdmLoaded = true;
    renderAll();
  }
  function periodEnd(mulai) {
    if (!mulai) return "";
    var p = mulai.split("-").map(Number), nd = Math.min(p[2], new Date(p[0], p[1] + 1, 0).getDate()), d = new Date(p[0], p[1], nd - 1); // 1 bulan penuh: tanggal yang sama bulan depan dikurangi sehari
    return isoDate(d);
  }
  function setIPreview(src) {
    var img = $("#i-preview"), wrapEl = $("#i-preview-wrap");
    if (!src) { img.removeAttribute("src"); wrapEl.hidden = true; return; }
    img.src = src; wrapEl.hidden = false;
  }
  function resetIForm() {
    $("#iform").reset();
    state.iEdit = null; state.iEndTouched = false;
    setOptions($("#i-posisi"), IPOSISI);
    $("#iform-title").textContent = "Tambah iklan";
    $("#i-submit").textContent = "Simpan iklan";
    $("#i-mulai").value = todayISO();
    $("#i-berakhir").value = periodEnd(todayISO());
    $("#i-tarif").value = "50000";
    $("#i-aktif").checked = true;
    $("#i-dibayar").checked = false;
    $("#i-hapusfoto-wrap").hidden = true;
    setIPreview(null);
  }
  function openIForm(a) {
    resetIForm();
    $("#i-msg").textContent = "";
    state.iConfirmDel = null;
    if (a) {
      state.iEdit = a; state.iEndTouched = true;
      $("#iform-title").textContent = "Ubah iklan";
      $("#i-submit").textContent = "Simpan perubahan";
      $("#i-nama").value = a.nama_usaha || "";
      $("#i-deskripsi").value = a.deskripsi || "";
      $("#i-wa").value = a.whatsapp || "";
      $("#i-posisi").value = a.posisi;
      $("#i-mulai").value = a.mulai; $("#i-berakhir").value = a.berakhir;
      $("#i-tarif").value = String(a.tarif || 0);
      $("#i-pemilik").value = a.pemilik || ""; $("#i-rumah").value = a.no_rumah || "";
      $("#i-aktif").checked = !!a.aktif; $("#i-dibayar").checked = !!a.dibayar;
      if (a.foto_path) { setIPreview(proofUrl(a.foto_path)); $("#i-hapusfoto-wrap").hidden = false; }
    }
    $("#iPanel").hidden = false;
    renderIklanAdmin();
    $("#iPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#i-nama").focus();
  }
  function closeIForm() { resetIForm(); $("#iPanel").hidden = true; $("#i-msg").textContent = ""; renderIklanAdmin(); }
  async function iUpdate(a, patch, okMsg) {
    try {
      var r = await sb.from("iklan").update(patch).eq("id", a.id).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      flashTemp(okMsg, "ok");
      await loadIklanAdmin(); loadIklan();
    } catch (e) { flash(errText(e, "Gagal menyimpan. Coba lagi."), "err"); }
  }
  async function deleteIklan(a) {
    try {
      var r = await sb.from("iklan").delete().eq("id", a.id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (a.foto_path) sb.storage.from(BUCKET).remove([a.foto_path]);
      state.iConfirmDel = null;
      if (state.iEdit && state.iEdit.id === a.id) closeIForm();
      flashTemp("Iklan dihapus.", "ok");
      await loadIklanAdmin(); loadIklan();
    } catch (e) { flash(errText(e, "Gagal menghapus. Coba lagi."), "err"); }
  }
  function iRow(a) {
    var st = iStatus(a), s = state.iStat[a.id] || {};
    var stat = function (label, v) { return h("div", { class: "istat" }, h("strong", { class: "num" }, Number(v || 0).toLocaleString("id-ID")), h("span", {}, label)); };
    var acts = h("div", { class: "rowact left" });
    if (state.iConfirmDel === a.id) {
      acts.append(
        h("button", { type: "button", class: "btn danger small", onclick: function () { deleteIklan(a); } }, "Ya, hapus"),
        h("button", { type: "button", class: "btn ghost small", onclick: function () { state.iConfirmDel = null; renderIklanAdmin(); } }, "Batal"));
    } else {
      if (!a.dibayar) acts.append(h("button", { type: "button", class: "btn small", onclick: function () { iUpdate(a, { dibayar: true }, "Ditandai sudah dibayar."); } }, "Tandai sudah dibayar"));
      acts.append(
        h("button", { type: "button", class: "btn ghost small", onclick: function () { openIForm(a); } }, "Ubah"),
        h("button", { type: "button", class: "btn ghost small", onclick: function () { iUpdate(a, { aktif: !a.aktif }, a.aktif ? "Iklan dinonaktifkan." : "Iklan diaktifkan."); } }, a.aktif ? "Nonaktifkan" : "Aktifkan"),
        h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.iConfirmDel = a.id; renderIklanAdmin(); } }, "Hapus"));
    }
    var pos = (IPOSISI.filter(function (x) { return x[0] === a.posisi; })[0] || ["", a.posisi])[1];
    return h("li", { class: "kcard adrow" + (state.iEdit && state.iEdit.id === a.id ? " editing" : "") },
      adMedia(a, "adthumb"),
      h("div", { class: "kbody" },
        h("div", { class: "kmain" },
          h("div", { class: "lhead" }, h("strong", { class: "kname" }, a.nama_usaha), h("span", { class: st[1] === "off" ? "chip" : "status " + st[1] }, st[0])),
          h("span", { class: "hint" }, (a.pemilik || "-") + (a.no_rumah ? " · No. " + a.no_rumah : "") + " · " + a.whatsapp),
          h("span", { class: "hint" }, dateLabel(a.mulai) + " sampai " + dateLabel(a.berakhir) + " · " + rp(a.tarif || 0) + " · " + pos)),
        h("div", { class: "istats" }, stat("Tayangan", s.tayang), stat("Klik iklan", s.klik), stat("Klik hubungi penjual", s.wa)),
        acts));
  }
  function renderIklanAdmin() {
    if (!state.admin) return;
    var wrap = $("#i-list"), err = $("#i-error");
    wrap.textContent = "";
    $("#i-summary").textContent = "";
    if (state.iAdmError) { err.textContent = iklanErr(state.iAdmError, "Daftar iklan"); err.hidden = false; return; }
    err.hidden = true;
    if (!state.iAdmLoaded) { wrap.append(h("p", { class: "empty card" }, "Memuat daftar iklan...")); return; }
    if (!state.iAdm.length) { wrap.append(h("p", { class: "empty card" }, "Belum ada iklan. Klik Tambah iklan untuk memulai.")); return; }
    var live = state.iAdm.filter(function (a) { return iStatus(a)[0] === "Tayang"; }).length;
    var tot = { t: 0, k: 0, w: 0 };
    Object.keys(state.iStat).forEach(function (id) { var s = state.iStat[id]; tot.t += Number(s.tayang || 0); tot.k += Number(s.klik || 0); tot.w += Number(s.wa || 0); });
    $("#i-summary").textContent = live + " iklan sedang tayang dari " + state.iAdm.length + " · total " + tot.t.toLocaleString("id-ID") + " tayangan, " + tot.k.toLocaleString("id-ID") + " klik, " + tot.w.toLocaleString("id-ID") + " klik hubungi penjual";
    var ul = h("ul", { class: "plain adlist" });
    state.iAdm.forEach(function (a) { ul.append(iRow(a)); });
    wrap.append(ul);
  }
  async function onIklanSubmit(ev) {
    ev.preventDefault();
    if (state.iSaving || !sb || !state.admin) return;
    var msg = $("#i-msg");
    var nama = $("#i-nama").value.trim().replace(/\s+/g, " ");
    var wa = normPhone($("#i-wa").value);
    var mulai = $("#i-mulai").value, akhir = $("#i-berakhir").value;
    var tarif = parseInt(digits($("#i-tarif").value), 10);
    if (!nama) { msg.textContent = "Isi nama usaha."; return; }
    if (!wa || !/^\+?[0-9]{8,15}$/.test(wa)) { msg.textContent = "Nomor WhatsApp tidak valid. Gunakan 8 sampai 15 digit, contoh 081234567890."; return; }
    if (!mulai || !akhir) { msg.textContent = "Isi tanggal mulai dan berakhir."; return; }
    if (akhir < mulai) { msg.textContent = "Tanggal berakhir tidak boleh sebelum tanggal mulai."; return; }
    var file = $("#i-foto").files[0], type = null;
    if (file) {
      type = fileType(file);
      if (!type || type === "application/pdf") { msg.textContent = "Foto harus berformat JPG, PNG, atau WebP. Foto HEIC dari iPhone perlu diubah ke JPG."; return; }
    }
    var row = {
      nama_usaha: nama, deskripsi: $("#i-deskripsi").value.replace(/\r\n/g, "\n").trim(), whatsapp: wa, posisi: $("#i-posisi").value,
      mulai: mulai, berakhir: akhir, tarif: isNaN(tarif) ? 0 : tarif,
      pemilik: $("#i-pemilik").value.trim() || null, no_rumah: $("#i-rumah").value.trim() || null,
      aktif: $("#i-aktif").checked, dibayar: $("#i-dibayar").checked
    };
    state.iSaving = true;
    var btn = $("#i-submit");
    btn.disabled = true; btn.textContent = "Menyimpan..."; msg.textContent = "";
    var up = null, old = null;
    try {
      var ed = state.iEdit;
      if (file) {
        var prep = await prepareFile(file, type);
        up = IKLAN_DIR + newId() + "." + TYPE_EXT[prep.type];
        var u = await sb.storage.from(BUCKET).upload(up, prep.blob, { contentType: prep.type, upsert: false });
        if (u.error) throw u.error;
        row.foto_path = up; row.foto_tipe = prep.type;
        old = ed && ed.foto_path ? ed.foto_path : null;
      } else if (ed && ed.foto_path && $("#i-hapusfoto").checked) {
        row.foto_path = null; row.foto_tipe = null; old = ed.foto_path;
      }
      var r = ed ? await sb.from("iklan").update(row).eq("id", ed.id).select() : await sb.from("iklan").insert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw { code: "42501" };
      if (old) sb.storage.from(BUCKET).remove([old]);
      var wasEdit = !!ed;
      resetIForm();
      $("#iPanel").hidden = true;
      flashTemp(wasEdit ? "Perubahan tersimpan." : "Iklan ditambahkan.", "ok");
      await loadIklanAdmin(); loadIklan();
    } catch (e) {
      if (up) sb.storage.from(BUCKET).remove([up]);
      var c = e && e.code ? String(e.code) : "";
      msg.textContent = (c === "42P01" || c === "PGRST205") ? "Fitur iklan belum siap. Jalankan supabase-tahap7.sql di SQL Editor Supabase." : errText(e, "Gagal menyimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      state.iSaving = false;
      btn.disabled = false;
      btn.textContent = state.iEdit ? "Simpan perubahan" : "Simpan iklan";
    }
  }

  // ======================================================================
  // PEMASANGAN EVENT
  // ======================================================================
  $("#period").addEventListener("change", function (e) { state.period = e.target.value; state.periodChosen = true; state.confirmDel = null; renderAll(); });
  $("#form").addEventListener("submit", onSubmit);
  $("#f-cancel").addEventListener("click", function () { resetForm(false); $("#f-msg").textContent = ""; renderAll(); });
  Array.prototype.forEach.call(document.querySelectorAll('input[name="jenis"]'), function (r) { r.addEventListener("change", syncJenisLabels); });
  ["#f-nominal", "#c-saldo"].forEach(function (s) { $(s).addEventListener("input", function (e) { e.target.value = fmtInput(e.target.value); }); });
  $("#c-save").addEventListener("click", saveConfig);
  $("#btn-pdf").addEventListener("click", exportPdf);
  $("#btn-csv").addEventListener("click", exportCsv);
  $("#proof-x").addEventListener("click", closeProof);
  $("#proof").addEventListener("click", function (e) { if (e.target === e.currentTarget) closeProof(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#proof").hidden) closeProof(); });
  function closeLogin() { $("#loginPanel").hidden = true; $("#login-msg").textContent = ""; $("#reg-msg").textContent = ""; }
  $("#btn-login").addEventListener("click", function () { switchAuthTab("in"); $("#loginPanel").hidden = false; $("#l-email").focus(); });
  $("#auth-tab-in").addEventListener("click", function () { switchAuthTab("in"); $("#l-email").focus(); });
  $("#auth-tab-up").addEventListener("click", function () { switchAuthTab("up"); $("#reg-nama").focus(); });
  $("#signupForm").addEventListener("submit", onSignup);
  $("#reg-kk4").addEventListener("input", function (e) { e.target.value = digits(e.target.value).slice(0, 4); });
  $("#login-cancel").addEventListener("click", closeLogin);
  $("#loginPanel").addEventListener("click", function (e) { if (e.target === e.currentTarget) closeLogin(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#loginPanel").hidden) closeLogin(); });
  $("#loginForm").addEventListener("submit", onLogin);
  Array.prototype.forEach.call(document.querySelectorAll(".pass-toggle"), function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-pass-target");
      var inp = id ? document.getElementById(id) : null;
      if (!inp) return;
      var show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", String(show));
      btn.setAttribute("aria-label", show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
      var eo = btn.querySelector(".eye-open"), ec = btn.querySelector(".eye-closed");
      if (eo) eo.hidden = show;
      if (ec) ec.hidden = !show;
    });
  });
  $("#btn-login-google").addEventListener("click", onGoogleLogin);
  $("#btn-signup-google").addEventListener("click", onGoogleLogin);
  $("#btn-logout").addEventListener("click", onLogout);
  document.addEventListener("click", function (e) { if (!$("#tabs").contains(e.target)) closeNavDrops(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeNavDrops(); });
  $("#btn-menu").addEventListener("click", openMobNav);
  $("#btn-menu-close").addEventListener("click", closeMobNav);
  $("#nav-backdrop").addEventListener("click", closeMobNav);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("#nav-drawer").classList.contains("open")) closeMobNav(); });
  window.addEventListener("hashchange", renderAll);

  // berita
  $("#btn-badd").addEventListener("click", function () { openBForm(null); });
  $("#bform").addEventListener("submit", onBeritaSubmit);
  $("#b-cancel").addEventListener("click", closeBForm);
  $("#b-more").addEventListener("click", function () { state.bLimit += 8; renderBerita(); });
  $("#b-isi").addEventListener("input", function (e) { $("#b-count").textContent = e.target.value.length + " / 5000"; });
  $("#b-foto").addEventListener("change", function (e) {
    var f = e.target.files[0];
    if (f && /^image\//.test(f.type)) { var u = URL.createObjectURL(f); setPreview(null); previewUrl = u; $("#b-preview").src = u; $("#b-preview-wrap").hidden = false; }
    else setPreview(state.bEdit && state.bEdit.foto_path ? proofUrl(state.bEdit.foto_path) : null);
  });

  $("#k-foto").addEventListener("change", function (e) {
    var f = e.target.files[0];
    if (f && /^image\//.test(f.type)) { var u = URL.createObjectURL(f); setKPreview(null); kPreviewUrl = u; $("#k-preview").src = u; $("#k-preview-wrap").hidden = false; }
    else setKPreview(state.kEdit && state.kEdit.foto_path ? proofUrl(state.kEdit.foto_path) : null);
  });

  // warga
  $("#btn-wadd").addEventListener("click", function () { openWForm(null); });
  $("#wform").addEventListener("submit", onWargaSubmit);
  $("#w-cancel").addEventListener("click", closeWForm);
  ["#w-kk", "#w-ktp"].forEach(function (s) { $(s).addEventListener("input", function (e) { e.target.value = digits(e.target.value).slice(0, 16); }); });
  var FILTER_IDS = { q: "#wf-q", min: "#wf-min", max: "#wf-max", gang: "#wf-gang", mukim: "#wf-mukim", rumah: "#wf-rumah", ktp: "#wf-ktp", ronda: "#wf-ronda", sort: "#wf-sort" };
  $("#w-lahir").addEventListener("input", syncWajibDefault);
  [].forEach.call(document.querySelectorAll('input[name="w-mukim"], input[name="w-jk"]'), function (r) { r.addEventListener("change", syncWajibDefault); });
  $("#w-kepala").addEventListener("change", syncWajibDefault);
  $("#w-ronda").addEventListener("change", function () { state.wRondaTouched = true; });
  Object.keys(FILTER_IDS).forEach(function (k) {
    $(FILTER_IDS[k]).addEventListener("input", function (e) {
      state.wf[k] = e.target.value;
      state.wLimit = 100;
      if (k === "min" || k === "max") { state.wf.umur = ""; renderAgeChips(); }
      renderWargaList();
    });
  });
  $("#wf-reset").addEventListener("click", function () {
    Object.keys(FILTER_IDS).forEach(function (k) { state.wf[k] = k === "sort" ? "nama" : ""; $(FILTER_IDS[k]).value = state.wf[k]; });
    state.wf.umur = "";
    state.wLimit = 100;
    renderAgeChips(); renderWargaList();
  });
  $("#w-more").addEventListener("click", function () { state.wLimit += 100; renderWargaList(); });
  $("#wg-bulan").addEventListener("change", function (e) {
    if (e.target.value) {
      state.iuranBulan = e.target.value;
      state.wgRdKey = null;
      loadIuran();
      loadWargaGangRonda(state.iuranBulan);
    }
  });
  $("#wg-gang").addEventListener("change", function (e) { state.wgGang = e.target.value; renderWargaGang(); });
  $("#wg-q").addEventListener("input", function (e) { state.wgQ = e.target.value; renderWargaGang(); });
  $("#btn-wpdf").addEventListener("click", exportWargaPdf);
  $("#btn-wcsv").addEventListener("click", exportWargaCsv);

  // inventaris
  $("#btn-ivadd").addEventListener("click", function () { openIvForm(null); });
  $("#ivform").addEventListener("submit", onInventarisSubmit);
  $("#iv-cancel").addEventListener("click", closeIvForm);
  $("#iv-q").addEventListener("input", function (e) { state.invQ = e.target.value; renderInventaris(); });
  $("#btn-pjadd").addEventListener("click", function () { openPjForm(null); });
  $("#pjform").addEventListener("submit", onPinjamSubmit);
  $("#pj-cancel").addEventListener("click", closePjForm);

  // program kerja & kalender
  $("#btn-padd").addEventListener("click", function () { openPrForm(null); });
  $("#prform").addEventListener("submit", onProgramSubmit);
  $("#pr-cancel").addEventListener("click", closePrForm);
  $("#pr-progress").addEventListener("input", function (e) { $("#pr-pval").textContent = e.target.value + "%"; });
  $("#pr-status").addEventListener("change", function () { if ($("#pr-status").value === "selesai") { $("#pr-progress").value = "100"; $("#pr-pval").textContent = "100%"; } });
  $("#kal-prev").addEventListener("click", function () {
    calState.month = addMonths(calState.month || monthStart(jakartaToday()), -1);
    calState.sel = calState.month;
    renderKalender();
  });
  $("#kal-next").addEventListener("click", function () {
    calState.month = addMonths(calState.month || monthStart(jakartaToday()), 1);
    calState.sel = calState.month;
    renderKalender();
  });
  $("#kal-today").addEventListener("click", function () {
    var t = jakartaToday();
    calState.month = monthStart(t);
    calState.sel = t;
    renderKalender();
  });

  // pengumuman, info penting, laporan
  $("#btn-aadd").addEventListener("click", function () { openAForm(null); });
  $("#aform").addEventListener("submit", onPengSubmit);
  $("#a-cancel").addEventListener("click", closeAForm);
  $("#a-isi").addEventListener("input", function (e) { $("#a-count").textContent = e.target.value.length + " / 2000"; });
  document.querySelectorAll('input[name="a-type"]').forEach(function (el) { el.addEventListener("change", syncAFormMode); });
  $("#btn-kadd").addEventListener("click", function () { openKForm(null); });
  $("#kform").addEventListener("submit", onKontakSubmit);
  $("#k-cancel").addEventListener("click", closeKForm);
  $("#btn-ladd").addEventListener("click", openLForm);
  $("#lform").addEventListener("submit", onLaporSubmit);
  $("#l-cancel").addEventListener("click", closeLForm);
  document.querySelectorAll('input[name="l-jenis"]').forEach(function (el) { el.addEventListener("change", syncLFormMode); });
  $("#l-more").addEventListener("click", function () { state.lLimit += 15; renderLaporan(); });
  $("#l-isi").addEventListener("input", function (e) { $("#l-count").textContent = e.target.value.length + " / 2000"; });
  $("#l-foto").addEventListener("change", function (e) {
    var f = e.target.files[0];
    if (f && /^image\//.test(f.type)) { var u = URL.createObjectURL(f); setLPreview(null); lPreviewUrl = u; $("#l-preview").src = u; $("#l-preview-wrap").hidden = false; }
    else setLPreview(null);
  });

  // pengurus
  $("#btn-gadd").addEventListener("click", function () { openGForm(null); });
  $("#gform").addEventListener("submit", onPengurusSubmit);
  $("#g-cancel").addEventListener("click", closeGForm);
  $("#g-peran").addEventListener("change", syncGangField);

  // iklan
  $("#btn-iadd").addEventListener("click", function () { openIForm(null); });
  $("#iform").addEventListener("submit", onIklanSubmit);
  $("#i-cancel").addEventListener("click", closeIForm);
  $("#i-mulai").addEventListener("change", function () { if (!state.iEndTouched) $("#i-berakhir").value = periodEnd($("#i-mulai").value); });
  $("#i-berakhir").addEventListener("change", function () { state.iEndTouched = true; });
  $("#i-foto").addEventListener("change", function (e) {
    var f = e.target.files[0];
    if (f && /^image\//.test(f.type)) setIPreview(URL.createObjectURL(f));
    else setIPreview(state.iEdit && state.iEdit.foto_path ? proofUrl(state.iEdit.foto_path) : null);
  });

  // ronda
  $("#p-prev").addEventListener("click", function () { pShift(-1); });
  $("#p-next").addEventListener("click", function () { pShift(1); });
  $("#p-auto").addEventListener("click", function () { pAction("auto"); });
  $("#p-fill").addEventListener("click", function () { pAction("fill"); });
  $("#p-copy").addEventListener("click", function () { pAction("copy"); });
  $("#p-reset").addEventListener("click", function () { state.pDraft = pCopy(state.pSaved); state.pSel = {}; state.pAsk = null; state.pMsg = ""; renderAtur(); });
  $("#p-save").addEventListener("click", pSave);
  $("#p-q").addEventListener("input", function () { state.pQ = $("#p-q").value; renderAtur(); });

  // ---------- lapor darurat (floating button) ----------
  var DARURAT_CATS = [
    ["keamanan", "Keamanan", "keamanan"],
    ["sakit", "Darurat Sakit", "lainnya"],
    ["ambulance", "Butuh Ambulance", "lainnya"],
    ["meninggal", "Orang Meninggal", "lainnya"],
    ["lainnya", "Darurat Lainnya", "lainnya"]
  ];
  var dCat = "keamanan", dSending = false;
  function renderDaruratCats() {
    var box = $("#d-cats");
    box.textContent = "";
    DARURAT_CATS.forEach(function (c) {
      box.append(h("button", {
        type: "button", class: "chipbtn", "aria-pressed": String(dCat === c[0]),
        onclick: function () { dCat = c[0]; renderDaruratCats(); }
      }, c[1]));
    });
  }
  function resetDaruratForm() {
    dCat = "keamanan";
    $("#dform").reset();
    $("#dform").hidden = false;
    $("#d-result").hidden = true;
    $("#d-msg").textContent = "";
    renderDaruratCats();
  }
  function openDarurat() {
    resetDaruratForm();
    $("#darurat-modal").hidden = false;
    $("#d-isi").focus();
  }
  function closeDarurat() {
    $("#darurat-modal").hidden = true;
    $("#fab-darurat").focus();
  }
  function buildDaruratWaButtons(text) {
    var box = $("#d-wa-list");
    box.textContent = "";
    var enc = encodeURIComponent(text);
    box.append(h("a", {
      class: "darurat-wa-btn", href: "https://wa.me/?text=" + enc,
      target: "_blank", rel: "noopener"
    }, "Kirim ke Grup / WhatsApp"));
    var priority = { darurat: 0, keamanan: 1, pengurus: 2 };
    var targets = (state.kontak || []).filter(function (k) {
      return k.kategori in priority && waLink(k.telepon);
    }).sort(function (a, b) {
      return priority[a.kategori] - priority[b.kategori];
    }).slice(0, 4);
    targets.forEach(function (k) {
      var base = waLink(k.telepon);
      box.append(h("a", {
        class: "darurat-wa-btn", href: base + "?text=" + enc,
        target: "_blank", rel: "noopener"
      }, "WA " + k.nama));
    });
  }
  async function onDaruratSubmit(ev) {
    ev.preventDefault();
    if (dSending) return;
    var isi = $("#d-isi").value.replace(/\r\n/g, "\n").trim();
    var msg = $("#d-msg");
    if (!isi) { msg.textContent = "Tuliskan kondisi darurat atau bantuan yang dibutuhkan."; $("#d-isi").focus(); return; }
    var lokasi = $("#d-lokasi").value.trim();
    var kontak = $("#d-kontak").value.trim();
    var catObj = DARURAT_CATS.filter(function (c) { return c[0] === dCat; })[0] || DARURAT_CATS[4];
    var notifText = "[DARURAT - " + catObj[1].toUpperCase() + "]\n" + isi
      + (lokasi ? "\nLokasi: " + lokasi : "")
      + (kontak ? "\nPelapor: " + kontak : "");
    var firstLine = isi.split("\n")[0].trim();
    var judul = "[DARURAT - " + catObj[1] + "] " + firstLine;
    if (judul.length > 120) judul = judul.slice(0, 117) + "...";

    dSending = true;
    var btn = $("#d-submit");
    btn.disabled = true; btn.textContent = "Mengirim..."; msg.textContent = "";
    var saved = false;
    try {
      if (sb) {
        var row = {
          kategori: catObj[2],
          judul: judul,
          isi: isi,
          lokasi: lokasi || "Lihat keterangan",
          tanggal_kejadian: todayISO(),
          nama_pelapor: kontak && !validPhone(kontak) ? kontak.slice(0, 80) : null,
          kontak_pelapor: kontak && validPhone(kontak) ? kontak.slice(0, 30) : null,
          foto_path: null,
          foto_tipe: null
        };
        var r = await sb.from("laporan").insert(row);
        if (!r.error) {
          saved = true;
          loadLaporan();
        }
      }
    } catch (e) { /* tetap tampilkan opsi WhatsApp darurat */ }
    finally {
      dSending = false;
      btn.disabled = false;
      btn.textContent = "Kirim Notifikasi Darurat";
    }
    $("#dform").hidden = true;
    $("#d-result-text").textContent = saved
      ? "Notifikasi darurat berhasil dicatat di portal. Segera teruskan juga melalui WhatsApp di bawah agar warga dan pengurus langsung menerima:"
      : "Notifikasi siap dikirim. Klik tombol WhatsApp di bawah untuk langsung menghubungi pengurus atau grup warga:";
    buildDaruratWaButtons(notifText);
    $("#d-result").hidden = false;
  }

  $("#fab-darurat").addEventListener("click", openDarurat);
  $("#darurat-close").addEventListener("click", closeDarurat);
  $("#darurat-modal").addEventListener("click", function (e) { if (e.target === e.currentTarget) closeDarurat(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#darurat-modal").hidden) closeDarurat(); });
  $("#dform").addEventListener("submit", onDaruratSubmit);
  $("#d-again").addEventListener("click", function () { resetDaruratForm(); $("#d-isi").focus(); });

  // ---------- push notification (Capacitor Android) ----------
  var pushToken = null;
  async function syncPushToken() {
    if (!sb || !pushToken) return;
    try {
      var userId = null;
      if (state.signedIn) {
        var s = await sb.auth.getSession();
        userId = s && s.data && s.data.session && s.data.session.user ? s.data.session.user.id : null;
      }
      await sb.from("device_tokens").upsert({
        token: pushToken,
        platform: "android",
        user_id: userId,
        is_admin: !!state.admin,
        updated_at: new Date().toISOString()
      }, { onConflict: "token" });
    } catch (e) { /* tabel device_tokens belum dibuat */ }
  }
  async function initPushNotifications() {
    var cap = window.Capacitor;
    var Push = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.PushNotifications;
    if (!Push) return;
    try {
      if (Push.createChannel) {
        await Push.createChannel({
          id: "darurat",
          name: "Lapor Darurat RT 007",
          description: "Notifikasi keadaan darurat warga",
          importance: 5,
          visibility: 1,
          vibration: true
        });
        await Push.createChannel({
          id: "umum",
          name: "Info & Laporan RT 007",
          description: "Pengumuman, berita, dan laporan warga",
          importance: 4,
          visibility: 1,
          vibration: true
        });
      }
      Push.addListener("registration", function (t) {
        if (t && t.value) { pushToken = t.value; syncPushToken(); }
      });
      Push.addListener("pushNotificationReceived", function (notif) {
        var d = (notif && notif.data) || {};
        var txt = (notif && notif.title ? notif.title + ": " : "") + (notif && notif.body ? notif.body : "Notifikasi baru.");
        flash(txt, d.type === "darurat" ? "err" : "ok");
        if (d.type === "darurat" || d.type === "laporan") loadLaporan();
        else if (d.type === "berita") loadBerita();
        else if (d.type === "pengumuman") loadPengumuman();
      });
      Push.addListener("pushNotificationActionPerformed", function (action) {
        var d = (action && action.notification && action.notification.data) || {};
        if (d.tab) location.hash = d.tab;
        if (d.type === "darurat" || d.type === "laporan") loadLaporan();
        else if (d.type === "berita") loadBerita();
        else if (d.type === "pengumuman") loadPengumuman();
      });
      var perm = await Push.checkPermissions();
      if (perm.receive === "prompt") perm = await Push.requestPermissions();
      if (perm.receive === "granted") await Push.register();
    } catch (e) {
      console.error("Gagal mengaktifkan push notification:", e);
    }
  }

  function initRondaSync() {
    if (!sb || !sb.channel) return;
    try {
      sb.channel("ronda-sync")
        .on("postgres_changes", { event: "*", schema: "public", table: "ronda_jadwal" }, function () {
          loadRonda();
          if (canAturRonda() && state.pKey && !pDirty() && !state.pSaving) loadAtur();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "ronda_absen" }, function () {
          loadRonda();
        })
        .subscribe();
    } catch (e) { /* abaikan jika realtime tidak aktif */ }
  }

  // ---------- analytics dasar (Website via Measurement ID; APK via native Firebase SDK) ----------
  var lastTrackedTab = "";
  function trackTabView(tabId) {
    if (!window.gtag || !tabId || tabId === lastTrackedTab) return;
    lastTrackedTab = tabId;
    window.gtag("event", "page_view", {
      page_title: "Portal RT 007 - " + tabId,
      page_path: "/#" + tabId
    });
  }
  function initWebAnalytics() {
    var cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) return;
    var mid = window.APP_CONFIG && String(window.APP_CONFIG.FIREBASE_MEASUREMENT_ID || "").trim();
    if (!/^G-[A-Z0-9]+$/i.test(mid)) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", mid, { send_page_view: false });
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(mid);
    document.head.appendChild(s);
    trackTabView(activeTab());
  }

  // ---------- info live: jam WIB, cuaca Sarimukti/Cibitung, pengingat sholat ----------
  var PRAYER_LIST = [["Fajr", "Subuh"], ["Dhuhr", "Dzuhur"], ["Asr", "Ashar"], ["Maghrib", "Maghrib"], ["Isha", "Isya"]];
  var livePrayers = null;
  var liveWeatherData = null;
  var ICO_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>';
  var ICO_PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
  function wibNowParts() {
    var now = new Date();
    var tStr = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false });
    var hm = tStr.split(":").map(Number);
    return { time: tStr + " WIB", mins: (hm[0] || 0) * 60 + (hm[1] || 0) };
  }
  function updatePrayerReminder() {
    var box = $("#live-prayer"), txt = $("#lp-text");
    if (!box || !txt || !livePrayers) return;
    var nowMin = wibNowParts().mins;
    var found = null;
    PRAYER_LIST.forEach(function (pair) {
      var raw = livePrayers[pair[0]];
      if (!raw) return;
      var m = /^(\d{1,2}):(\d{2})/.exec(String(raw));
      if (!m) return;
      var pMin = Number(m[1]) * 60 + Number(m[2]);
      var diff = nowMin - pMin;
      if (diff >= -20 && diff <= 25) {
        found = diff < 0
          ? "Menjelang waktu " + pair[1] + " (" + m[1] + ":" + m[2] + " WIB)"
          : "Waktunya Sholat " + pair[1] + " (" + m[1] + ":" + m[2] + " WIB)";
      }
    });
    if (found) {
      txt.textContent = found;
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }
  function liveSeg(cls, svg, text) {
    var ico = h("span", { class: "tico", "aria-hidden": "true" });
    ico.innerHTML = svg;
    return h("span", { class: "live-seg " + cls }, ico, h("span", {}, text));
  }
  function updateLiveClock() {
    var el = $("#live-main-text");
    if (el) {
      el.textContent = "";
      el.append(liveSeg("t", ICO_CLOCK, wibNowParts().time));
      if (liveWeatherData) {
        el.append(h("span", { class: "lw-sep" }, "|"), liveSeg("w", liveWeatherData.ico, liveWeatherData.text));
      }
      el.append(h("span", { class: "lw-sep" }, "|"), liveSeg("l", ICO_PIN, "Sarimukti, Cibitung"));
    }
    updatePrayerReminder();
  }
  function weatherInfo(code) {
    var c = Number(code);
    var sunIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    var cloudIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H9a5 5 0 0 1-.5-9.98A6 6 0 0 1 20 11a4 4 0 0 1-2.5 8z"/></svg>';
    var rainIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 13v8M8 13v8M12 15v8"/><path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/></svg>';
    if (c === 0) return { label: "Cerah", ico: sunIco };
    if (c <= 2) return { label: "Cerah berawan", ico: sunIco };
    if (c === 3 || c === 45 || c === 48) return { label: "Berawan", ico: cloudIco };
    if (c >= 51 && c <= 57) return { label: "Gerimis", ico: rainIco };
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { label: "Hujan", ico: rainIco };
    if (c >= 95) return { label: "Hujan petir", ico: rainIco };
    return { label: "Berawan", ico: cloudIco };
  }
  async function loadLiveWeather() {
    try {
      var res = await fetch("https://api.open-meteo.com/v1/forecast?latitude=-6.224&longitude=107.095&current=temperature_2m,weather_code&timezone=Asia%2FJakarta");
      if (!res.ok) return;
      var data = await res.json();
      var cur = data && data.current;
      if (!cur) return;
      var info = weatherInfo(cur.weather_code);
      liveWeatherData = { text: Math.round(cur.temperature_2m) + "°C, " + info.label, ico: info.ico };
      updateLiveClock();
    } catch (e) { /* abaikan jika offline */ }
  }
  async function loadPrayerTimes() {
    try {
      var res = await fetch("https://api.aladhan.com/v1/timings?latitude=-6.224&longitude=107.095&method=20");
      if (!res.ok) return;
      var data = await res.json();
      if (data && data.data && data.data.timings) {
        livePrayers = data.data.timings;
        updatePrayerReminder();
      }
    } catch (e) { /* abaikan jika offline */ }
  }
  function initLiveInfo() {
    updateLiveClock();
    setInterval(updateLiveClock, 15000);
    loadLiveWeather();
    setInterval(loadLiveWeather, 15 * 60 * 1000);
    loadPrayerTimes();
    setInterval(loadPrayerTimes, 6 * 60 * 60 * 1000);
  }

  // ---------- halaman profil saya (warga & pengurus) ----------
  function mask4(s) {
    var d = digits(s);
    return d.length >= 4 ? "••••" + d.slice(-4) : "";
  }
  function resolveMyFamily() {
    if (state.keluarga && state.keluarga.length) return state.keluarga;
    if (!state.staff || !state.warga || !state.warga.length) return [];
    var cw = state.wargaAkun || {}, pr = state.profile || {};
    var targetKk = cw.no_kk || "";
    var anchor = null;
    if (targetKk) {
      anchor = state.warga.filter(function (w) { return w.no_kk === targetKk; })[0];
    }
    if (!anchor && pr.nama) {
      var nm = pr.nama.trim().toLowerCase();
      anchor = state.warga.filter(function (w) { return String(w.nama || "").trim().toLowerCase() === nm; })[0];
    }
    if (!anchor) return [];
    var list = anchor.no_kk
      ? state.warga.filter(function (w) { return w.no_kk === anchor.no_kk; })
      : state.warga.filter(function (w) { return anchor.gang && anchor.no_rumah && w.gang === anchor.gang && w.no_rumah === anchor.no_rumah; });
    return list.slice().sort(function (a, b) {
      var ka = a.kepala_keluarga ? 0 : 1, kb = b.kepala_keluarga ? 0 : 1;
      if (ka !== kb) return ka - kb;
      return (a.tanggal_lahir || "9999-99-99").localeCompare(b.tanggal_lahir || "9999-99-99") || ncmp(a.nama, b.nama);
    }).map(function (w) {
      return Object.assign({}, w, { no_kk_mask: mask4(w.no_kk), no_ktp_mask: mask4(w.no_ktp) });
    });
  }
  function familyRoleLabel(w, idx, all) {
    if (w.kepala_keluarga) return "Kepala Keluarga / Suami";
    var spouseIdx = -1;
    for (var i = 0; i < all.length; i++) {
      if (!all[i].kepala_keluarga && all[i].jenis_kelamin === "P" && (ageOf(all[i].tanggal_lahir) == null || ageOf(all[i].tanggal_lahir) >= 17)) {
        spouseIdx = i; break;
      }
    }
    if (idx === spouseIdx) return "Istri";
    var childNo = 0;
    for (var j = 0; j <= idx; j++) {
      if (!all[j].kepala_keluarga && j !== spouseIdx) childNo++;
    }
    return "Anak " + Math.max(1, childNo);
  }
  function renderProfil() {
    var card = $("#prof-card"), vp = $("#prof-verif-panel"), kp = $("#prof-keluarga-panel"), rpEl = $("#prof-ronda-panel"), ap = $("#prof-admin-verif"), actEl = $("#prof-aktivitas-panel");
    if (!card) return;
    card.textContent = "";
    if (!state.signedIn) {
      vp.hidden = true; kp.hidden = true; rpEl.hidden = true; ap.hidden = true;
      if (actEl) actEl.hidden = true;
      return;
    }
    var pr = state.profile || {}, cw = state.wargaAkun || {};
    var fam = resolveMyFamily();
    var firstW = fam[0] || {};
    var gangVal = firstW.gang || cw.gang || pr.gang || "";
    var rumahVal = firstW.no_rumah || cw.no_rumah || "";
    var kkVal = firstW.no_kk_mask || (cw.kk_last4 ? "••••" + cw.kk_last4 : "");
    var avSrc = state.staff ? (pengurusIcon(state.role, pr.gang || gangVal) || "logo.png") : (gangIcon(gangVal) || "logo.png");
    var dispName = (state.staff ? pr.nama : cw.nama_kepala) || firstW.nama || state.label || state.email;
    var stChip = state.staff
      ? h("span", { class: "chip alt" }, state.label)
      : h("span", { class: "chip" + (cw.status === "terverifikasi" ? " ok" : "") },
          cw.status === "terverifikasi" ? "Warga Terverifikasi" : cw.status === "ditolak" ? "Ditolak" : "Menunggu Verifikasi");

    card.append(
      h("div", { class: "prof-head" },
        h("img", { src: avSrc, alt: "", class: "prof-av" }),
        h("div", { class: "prof-info" },
          h("div", { class: "prof-name-row" },
            h("span", { class: "prof-name" }, dispName),
            stChip),
          h("div", { class: "prof-meta-row" },
            h("span", {}, "No. Rumah: ", h("strong", {}, rumahVal || "-")),
            h("span", {}, "Gang: ", h("strong", {}, gangVal || "-")),
            h("span", {}, "No. KK: ", h("strong", {}, kkVal || "-"))),
          h("span", { class: "hint" }, state.email))));

    vp.hidden = fam.length > 0;
    if (!vp.hidden && (cw.nama_kepala || pr.nama) && !$("#pv-nama").value) {
      $("#pv-nama").value = cw.nama_kepala || pr.nama || "";
      $("#pv-gang").value = cw.gang || pr.gang || "";
      $("#pv-rumah").value = cw.no_rumah || "";
      $("#pv-kk4").value = cw.kk_last4 || "";
    }

    kp.hidden = !fam.length;
    if (!kp.hidden) {
      $("#pk-sub").textContent = "No. KK " + (kkVal || "-") + " · " + fam.length + " anggota keluarga";
      var pkList = $("#pk-list");
      pkList.textContent = "";
      fam.forEach(function (w, idx) {
        var age = ageOf(w.tanggal_lahir);
        var famRole = familyRoleLabel(w, idx, fam);
        pkList.append(h("div", { class: "prof-mem" + (w.kepala_keluarga ? " head" : "") },
          h("div", { class: "prof-mem-top" },
            h("span", { class: "prof-mem-name" }, w.nama),
            h("span", { class: "chip" + (w.kepala_keluarga ? " alt" : "") }, famRole)),
          h("span", { class: "hint" }, (age != null ? age + " th · " : "") + (w.jenis_kelamin === "L" ? "Laki-laki" : w.jenis_kelamin === "P" ? "Perempuan" : "")),
          w.no_ktp_mask ? h("span", { class: "hint" }, "NIK: " + w.no_ktp_mask) : null,
          h("div", { class: "chips" },
            w.status_mukim ? h("span", { class: "chip" }, w.status_mukim === "mukim" ? "Mukim" : "Tidak mukim") : null,
            w.status_rumah ? h("span", { class: "chip" }, w.status_rumah === "sendiri" ? "Milik sendiri" : "Kontrak") : null)));
      });
    }

    // Status Iuran Bulan Ini untuk keluarga warga
    var piPanel = $("#prof-iuran-panel");
    if (piPanel) {
      var headW = fam.filter(function (w) { return w.kepala_keluarga; })[0] || fam[0];
      piPanel.hidden = !headW;
      if (!piPanel.hidden) {
        var piList = $("#pi-list");
        piList.textContent = "";
        var irec = iuranForWarga(headW.id);
        var ist = irec ? irec.status : "belum";
        var lblSt = ist === "disetor_rt" ? "Sudah disetor ke Bendahara RT"
          : ist === "di_pic" ? "Sudah diterima PIC Gang"
          : "Belum bayar bulan ini";
        var clsSt = ist === "disetor_rt" ? "kembali" : ist === "di_pic" ? "dipinjam" : "";
        piList.append(h("div", { class: "pjcard " + clsSt },
          h("div", { class: "pjtop" },
            h("span", { class: "pjtitle" }, "Iuran " + monthLabel(state.iuranBulan + "-01")),
            h("span", { class: "pjbadge " + clsSt }, lblSt)),
          irec && irec.dicatat_oleh
            ? h("p", { class: "hint" }, "Diperbarui oleh " + irec.dicatat_oleh + (irec.updated_at ? " · " + dateLabel(isoDate(new Date(irec.updated_at))) : ""))
            : h("p", { class: "hint" }, "Pembayaran iuran dilakukan melalui PIC Gang Anda.")));
      }
    }

    // Jadwal ronda keluarga bulan ini
    var famNames = {};
    fam.forEach(function (w) { famNames[String(w.nama || "").trim().toLowerCase()] = true; });
    if (dispName) famNames[String(dispName).trim().toLowerCase()] = true;
    var myRonda = rondaRows().filter(function (r) { return famNames[String(r.nama || "").trim().toLowerCase()]; });
    rpEl.hidden = !fam.length && !myRonda.length;
    if (!rpEl.hidden) {
      var rl = $("#prn-list");
      rl.textContent = "";
      if (!myRonda.length) {
        rl.append(h("p", { class: "hint" }, "Tidak ada anggota keluarga yang terjadwal ronda bulan ini."));
      } else {
        myRonda.forEach(function (r) {
          rl.append(h("div", { class: "kal-ev ronda", style: "margin-bottom:8px;" },
            h("strong", {}, r.nama + " — Kelompok " + r.kelompok),
            h("span", { class: "kal-ev-sub" }, longDate(r.tanggal) + (r.status ? " · Status: " + r.status : ""))));
        });
      }
    }

    // Aktivitas Pribadi (Peminjaman, Berita, Like & Polling)
    if (actEl) {
      actEl.hidden = false;
      var paList = $("#pa-list");
      paList.textContent = "";
      var myLoans = (state.pinjam || []).filter(function (p) {
        return famNames[String(p.peminjam_nama || "").trim().toLowerCase()];
      });
      var myPosts = state.staff ? (state.berita || []).filter(function (b) {
        return b.oleh_email && b.oleh_email === String(state.email || "").toLowerCase();
      }) : [];
      var likeCnt = Object.keys(state.bLiked || {}).filter(function (k) { return state.bLiked[k]; }).length;
      var voteCnt = Object.keys(state.pMyVote || {}).length;

      myLoans.slice(0, 5).forEach(function (p) {
        paList.append(h("div", { class: "kal-ev prog" },
          h("strong", {}, "Pinjam Inventaris: " + p.barang_nama + " (" + p.jumlah + ")"),
          h("span", { class: "kal-ev-sub" }, "Status: " + (p.status === "kembali" ? "Dikembalikan" : "Sedang dipinjam") + " · " + dateLabel(p.tanggal_pinjam))));
      });
      myPosts.slice(0, 5).forEach(function (b) {
        paList.append(h("div", { class: "kal-ev acara" },
          h("strong", {}, "Posting Berita: " + parseBeritaTag(b.judul).title),
          h("span", { class: "kal-ev-sub" }, longDate(b.tanggal))));
      });
      paList.append(h("div", { class: "kal-ev" },
        h("strong", {}, "Interaksi di Portal"),
        h("span", { class: "kal-ev-sub" }, likeCnt + " berita disukai · " + voteCnt + " polling pengumuman diikuti")));
    }

    // Panel persetujuan akun warga baru untuk Pengurus / PIC
    var pend = state.pendingWarga || [];
    ap.hidden = !state.staff;
    if (!ap.hidden) {
      var pl = $("#pav-list");
      pl.textContent = "";
      if (state.pendingWargaErr) {
        pl.append(h("p", { class: "notice err" }, errText(state.pendingWargaErr, "Gagal memuat daftar persetujuan akun warga. Pastikan supabase-akun-warga.sql & supabase-inventaris-pinjam.sql sudah dijalankan.")));
      } else if (!pend.length) {
        pl.append(h("div", { class: "rowact left" },
          h("span", { class: "hint" }, "Belum ada pendaftar warga yang menunggu persetujuan."),
          h("button", { type: "button", class: "btn ghost small", onclick: function () { loadPendingWargaAkun(); } }, "Muat ulang")));
      } else {
        pend.forEach(function (a) {
          pl.append(h("div", { class: "pjcard dipinjam", style: "margin-bottom:10px;" },
            h("div", { class: "pjtop" },
              h("span", { class: "pjtitle" }, a.nama_kepala),
              h("span", { class: "pjbadge dipinjam" }, "Menunggu")),
            h("div", { class: "pjmeta" },
              h("div", {}, h("span", {}, "Email: "), h("strong", {}, a.email)),
              h("div", {}, h("span", {}, "Alamat: "), h("strong", {}, [a.gang, a.no_rumah].filter(Boolean).join(" "))),
              h("div", {}, h("span", {}, "4 digit akhir KK: "), h("strong", {}, a.kk_last4 || "-"))),
            h("div", { class: "rowact left" },
              h("button", { type: "button", class: "btn small", onclick: function () { approveWargaAkun(a, true); } }, "Setujui sebagai warga"),
              h("button", { type: "button", class: "btn danger ghost small", onclick: function () { approveWargaAkun(a, false); } }, "Tolak"))));
        });
      }
    }
    renderProfilToko();
  }
  async function onVerifyWargaSubmit(ev) {
    ev.preventDefault();
    if (!sb || !state.signedIn) return;
    var msg = $("#pv-msg");
    var nama = $("#pv-nama").value.trim().replace(/\s+/g, " ");
    var gang = $("#pv-gang").value.trim().replace(/\s+/g, " ");
    var rumah = $("#pv-rumah").value.trim().replace(/\s+/g, " ");
    var kk4 = digits($("#pv-kk4").value);
    if (nama.length < 3) { msg.textContent = "Isi nama lengkap (Suami / Istri sesuai KK)."; return; }
    if (!gang || !rumah) { msg.textContent = "Isi gang dan nomor rumah."; return; }
    if (kk4.length !== 4) { msg.textContent = "Isi tepat 4 digit terakhir No. KK."; return; }
    var btn = $("#pv-submit");
    btn.disabled = true; btn.textContent = "Memeriksa..."; msg.textContent = "";
    try {
      var res = await sb.rpc("daftar_verifikasi_warga", {
        p_nama_kepala: nama, p_gang: gang, p_no_rumah: rumah, p_kk_last4: kk4
      });
      if (res.error) throw res.error;
      var s = await sb.auth.getSession();
      if (s && s.data && s.data.session) await loadWargaAkun(s.data.session);
      applyAuthUi();
      renderProfil();
      msg.textContent = res.data && res.data.status === "terverifikasi"
        ? "Berhasil terverifikasi! Data keluarga Anda kini tampil di bawah."
        : "Data belum cocok otomatis; permintaan dikirim ke pengurus/PIC untuk disetujui.";
    } catch (e) {
      msg.textContent = "Gagal memverifikasi. Pastikan supabase-akun-warga.sql sudah dijalankan.";
    } finally {
      btn.disabled = false;
      btn.textContent = "Verifikasi Data Saya";
    }
  }
  async function approveWargaAkun(a, ok) {
    if (!sb || !state.staff) return;
    try {
      var aNama = String(a.nama_kepala || "").trim().toLowerCase();
      var aKk4 = digits(a.kk_last4 || "");
      var aRumah = String(a.no_rumah || "").trim().toLowerCase();
      var match = ok ? (
        (state.warga || []).filter(function (w) {
          return String(w.nama || "").trim().toLowerCase() === aNama && w.no_kk;
        })[0]
        || (state.warga || []).filter(function (w) {
          var wKk4 = digits(w.no_kk || "").slice(-4);
          var wRumah = String(w.no_rumah || "").trim().toLowerCase();
          return aKk4.length === 4 && wKk4 === aKk4 && (!aRumah || wRumah === aRumah) && w.no_kk;
        })[0]
      ) : null;
      var patch = { status: ok ? "terverifikasi" : "ditolak", updated_at: new Date().toISOString() };
      if (match && match.no_kk) patch.no_kk = match.no_kk;
      var r = await sb.from("akun_warga").update(patch).eq("user_id", a.user_id);
      if (r.error) throw r.error;
      flashTemp(ok ? "Akun warga disetujui." : "Akun warga ditolak.", "ok");
      await loadPendingWargaAkun();
    } catch (e) { flash("Gagal memperbarui status akun warga.", "err"); }
  }

  $("#pvform").addEventListener("submit", onVerifyWargaSubmit);
  $("#pv-kk4").addEventListener("input", function (e) { e.target.value = digits(e.target.value).slice(0, 4); });
  $("#btn-pk-update").addEventListener("click", function () {
    goTab("laporan");
    openLForm();
    setPick("l-jenis", "pengajuan");
    syncLFormMode();
    $("#l-judul").value = "Pembaruan Data KK (" + ((state.wargaAkun && state.wargaAkun.nama_kepala) || state.email) + ")";
    $("#l-lokasi").value = state.wargaAkun ? [state.wargaAkun.gang, state.wargaAkun.no_rumah].filter(Boolean).join(" ") : "";
    $("#l-isi").focus();
  });

  // ---------- mulai ----------
  resetForm(false);
  resetGForm();
  resetBForm();
  resetWForm(false);
  resetAForm();
  resetKForm();
  resetLForm();
  resetIForm();
  // ======================================================================
  // KOMENTAR BERITA & PELAPORAN (khusus akun yang sudah masuk)
  // ======================================================================
  state.komentar = [];
  state.cmtOpen = {};
  state.cmtSaving = {};
  var cmtSeq = 0;

  async function loadKomentar() {
    if (!sb) return;
    var my = ++cmtSeq;
    try {
      var r = await sb.from("komentar").select("*").order("created_at", { ascending: true }).limit(1000);
      if (r.error) throw r.error;
      if (my !== cmtSeq) return;
      state.komentar = r.data || [];
    } catch (e) {
      if (my !== cmtSeq) return;
      state.komentar = [];
    }
    var cur = activeTab();
    if (cur === "beranda") renderBerita();
    else if (cur === "laporan") renderLaporan();
  }
  function commentsFor(type, id) {
    return (state.komentar || []).filter(function (c) { return c.target_type === type && c.target_id === id; });
  }
  function commentToggleBtn(type, id) {
    var k = type + ":" + id;
    var cnt = commentsFor(type, id).length;
    var ico = h("span", { class: "tico" });
    ico.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    return h("button", {
      type: "button",
      class: type === "berita" ? "fb-act-btn" : "btn ghost small",
      "aria-expanded": String(!!state.cmtOpen[k]),
      onclick: function () {
        state.cmtOpen[k] = !state.cmtOpen[k];
        if (type === "berita") renderBerita();
        else renderLaporan();
      }
    }, ico, h("span", {}, "Komentar" + (cnt ? " (" + cnt + ")" : "")));
  }
  async function saveKomentar(type, id, isi, inputEl) {
    var k = type + ":" + id;
    if (!sb || !state.signedIn || !state.user || state.cmtSaving[k]) return;
    var txt = String(isi || "").trim();
    if (!txt) return;
    state.cmtSaving[k] = true;
    try {
      var authorName = (state.profile && state.profile.nama)
        || (state.wargaProfile && state.wargaProfile.nama)
        || (state.user.user_metadata && (state.user.user_metadata.full_name || state.user.user_metadata.name))
        || (state.email ? state.email.split("@")[0] : "Warga");
      var authorRole = state.role ? roleLabel(state.role) : "Warga";
      var r = await sb.from("komentar").insert({
        target_type: type,
        target_id: id,
        user_id: state.user.id,
        author_name: authorName,
        author_role: authorRole,
        isi: txt.slice(0, 500)
      }).select();
      if (r.error) throw r.error;
      if (r.data && r.data[0]) state.komentar.push(r.data[0]);
      if (inputEl) inputEl.value = "";
      state.cmtOpen[k] = true;
    } catch (e) {
      var c = e && e.code;
      flash((c === "42P01" || c === "PGRST205")
        ? "Tabel komentar belum dibuat. Jalankan supabase-komentar.sql di SQL Editor Supabase."
        : errText(e, "Gagal mengirim komentar."), "err");
    } finally {
      delete state.cmtSaving[k];
      if (type === "berita") renderBerita();
      else renderLaporan();
    }
  }
  async function deleteKomentar(c) {
    if (!sb || !state.signedIn) return;
    try {
      var r = await sb.from("komentar").delete().eq("id", c.id);
      if (r.error) throw r.error;
      state.komentar = state.komentar.filter(function (x) { return x.id !== c.id; });
    } catch (e) {
      flash(errText(e, "Gagal menghapus komentar."), "err");
    }
    if (c.target_type === "berita") renderBerita();
    else renderLaporan();
  }
  function commentsThreadEl(type, id) {
    var k = type + ":" + id;
    if (!state.cmtOpen[k]) return null;
    var list = commentsFor(type, id);
    var box = h("div", { class: "cmt-box" });
    if (!list.length) {
      box.append(h("p", { class: "hint cmt-empty" }, "Belum ada komentar. Jadilah yang pertama menanggapi."));
    } else {
      var ul = h("ul", { class: "plain cmt-list" });
      list.forEach(function (c) {
        var canDel = state.admin || (state.user && c.user_id === state.user.id);
        var dt = c.created_at ? dateLabel(isoDate(new Date(c.created_at))) : "";
        ul.append(h("li", { class: "cmt-item" },
          h("div", { class: "cmt-head" },
            h("strong", {}, c.author_name || "Warga"),
            c.author_role ? h("span", { class: "chip alt cmt-role" }, c.author_role) : null,
            dt ? h("span", { class: "hint" }, dt) : null,
            canDel ? h("button", { type: "button", class: "cmt-del", "aria-label": "Hapus komentar", onclick: function () { deleteKomentar(c); } }, "Hapus") : null),
          h("p", { class: "cmt-body" }, c.isi)));
      });
      box.append(ul);
    }
    if (state.signedIn) {
      var inp = h("input", { type: "text", maxlength: "500", placeholder: "Tulis komentar singkat...", "aria-label": "Tulis komentar" });
      var btn = h("button", { type: "submit", class: "btn small" }, "Kirim");
      if (state.cmtSaving[k]) { inp.disabled = true; btn.disabled = true; }
      var form = h("form", { class: "cmt-form" }, inp, btn);
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        saveKomentar(type, id, inp.value, inp);
      });
      box.append(form);
    } else {
      box.append(h("p", { class: "hint cmt-login-hint" },
        "Hanya warga yang sudah masuk yang dapat berkomentar. ",
        h("button", { type: "button", class: "linkbtn", onclick: function () { openAuthModal("signin"); } }, "Masuk sekarang")));
    }
    return box;
  }

  // ======================================================================
  // GALERI DOKUMENTASI KEGIATAN RT (foto terkompres ringan)
  // ======================================================================
  var GALERI_DIR = "galeri/";
  state.galeri = [];
  state.glLoaded = false;
  state.glError = null;
  state.glFilter = "";
  state.glSaving = false;
  state.glConfirmDel = null;
  state.glPrepared = null;
  var glSeq = 0;

  async function loadGaleri() {
    if (!sb) return;
    var my = ++glSeq;
    try {
      var r = await sb.from("galeri_kegiatan").select("*").order("tanggal", { ascending: false }).order("created_at", { ascending: false }).limit(500);
      if (r.error) throw r.error;
      if (my !== glSeq) return;
      state.galeri = r.data || [];
      state.glError = null;
    } catch (e) {
      if (my !== glSeq) return;
      state.glError = e || {};
    }
    state.glLoaded = true;
    if (activeTab() === "galeri") renderGaleri();
  }
  function resetGlForm() {
    $("#glform").reset();
    $("#gl-tgl").value = jakartaToday();
    $("#gl-preview").hidden = true;
    $("#gl-preview").removeAttribute("src");
    $("#gl-comp-info").textContent = "Maksimal resolusi 1024px, target ukuran di bawah 220 KB agar hemat kuota & penyimpanan.";
    $("#gl-msg").textContent = "";
    state.glPrepared = null;
  }
  function openGlForm() {
    resetGlForm();
    $("#gl-panel").hidden = false;
    $("#gl-kegiatan").focus();
  }
  function closeGlForm() {
    resetGlForm();
    $("#gl-panel").hidden = true;
  }
  async function onGlFileChange(ev) {
    var file = ev.target.files && ev.target.files[0];
    var info = $("#gl-comp-info"), prev = $("#gl-preview");
    state.glPrepared = null;
    if (!file) { prev.hidden = true; info.textContent = "Maksimal resolusi 1024px, target ukuran di bawah 220 KB."; return; }
    var type = fileType(file);
    if (!type || type.indexOf("image/") !== 0) {
      $("#gl-msg").textContent = "Gunakan foto JPG, PNG, atau WebP.";
      prev.hidden = true;
      return;
    }
    $("#gl-msg").textContent = "";
    info.textContent = "Mengompres foto (" + Math.round(file.size / 1024) + " KB)...";
    try {
      var prep = await prepareFile(file, type, { max: 1024, targetBytes: 220 * 1024 });
      state.glPrepared = prep;
      var url = URL.createObjectURL(prep.blob);
      prev.src = url;
      prev.hidden = false;
      info.textContent = "Siap diunggah: " + Math.round(prep.blob.size / 1024) + " KB (dikompres dari " + Math.round(file.size / 1024) + " KB)";
    } catch (e) {
      info.textContent = errText(e, "Gagal mengompres foto.");
      prev.hidden = true;
    }
  }
  async function onGaleriSubmit(ev) {
    ev.preventDefault();
    if (!sb || !state.staff || state.glSaving) return;
    var keg = $("#gl-kegiatan").value.trim();
    var tgl = $("#gl-tgl").value;
    var ket = $("#gl-ket").value.trim();
    var file = $("#gl-foto").files && $("#gl-foto").files[0];
    var msg = $("#gl-msg");
    if (!keg) { msg.textContent = "Nama kegiatan wajib diisi."; $("#gl-kegiatan").focus(); return; }
    if (!tgl) { msg.textContent = "Tanggal kegiatan wajib diisi."; $("#gl-tgl").focus(); return; }
    if (!file) { msg.textContent = "Pilih foto terlebih dahulu."; $("#gl-foto").focus(); return; }
    var type = fileType(file);
    if (!type || type.indexOf("image/") !== 0) { msg.textContent = "Format foto harus JPG, PNG, atau WebP."; return; }
    state.glSaving = true;
    var btn = $("#gl-submit");
    btn.disabled = true; btn.textContent = "Mengunggah...";
    msg.textContent = "";
    var uploadedPath = null;
    try {
      var prep = state.glPrepared || await prepareFile(file, type, { max: 1024, targetBytes: 220 * 1024 });
      uploadedPath = GALERI_DIR + (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)) + "." + TYPE_EXT[prep.type];
      var up = await sb.storage.from(BUCKET).upload(uploadedPath, prep.blob, { contentType: prep.type, cacheControl: "31536000", upsert: false });
      if (up.error) throw up.error;
      var r = await sb.from("galeri_kegiatan").insert({
        kegiatan: keg,
        tanggal: tgl,
        keterangan: ket || null,
        foto_path: uploadedPath,
        dibuat_oleh: state.label || state.email
      }).select();
      if (r.error) throw r.error;
      closeGlForm();
      flashTemp("Foto kegiatan ditambahkan ke galeri.", "ok");
      await loadGaleri();
    } catch (e) {
      if (uploadedPath) { try { await sb.storage.from(BUCKET).remove([uploadedPath]); } catch (_) {} }
      var c = e && e.code;
      msg.textContent = (c === "42P01" || c === "PGRST205")
        ? "Tabel galeri_kegiatan belum dibuat. Jalankan supabase-galeri.sql di SQL Editor Supabase."
        : errText(e, "Gagal mengunggah foto galeri.");
    } finally {
      state.glSaving = false;
      btn.disabled = false; btn.textContent = "Simpan foto";
    }
  }
  async function deleteGaleri(g) {
    if (!sb || !state.staff) return;
    try {
      var r = await sb.from("galeri_kegiatan").delete().eq("id", g.id);
      if (r.error) throw r.error;
      if (g.foto_path) { try { await sb.storage.from(BUCKET).remove([g.foto_path]); } catch (_) {} }
      state.glConfirmDel = null;
      flashTemp("Foto galeri dihapus.", "ok");
      await loadGaleri();
    } catch (e) {
      flash(errText(e, "Gagal menghapus foto."), "err");
    }
  }
  function renderGaleri() {
    $("#btn-gladd").hidden = !state.staff;
    if (!state.staff && !$("#gl-panel").hidden) closeGlForm();
    var err = $("#gl-err"), listEl = $("#gl-list");
    listEl.textContent = "";
    if (state.glError) {
      var c = state.glError.code;
      err.textContent = (c === "42P01" || c === "PGRST205")
        ? "Fitur galeri belum diaktifkan. Jalankan supabase-galeri.sql di SQL Editor Supabase."
        : errText(state.glError, "Gagal memuat galeri kegiatan.");
      err.hidden = false;
      return;
    }
    err.hidden = true;
    if (!state.glLoaded) {
      listEl.append(h("p", { class: "empty card" }, "Memuat galeri kegiatan..."));
      return;
    }
    var seenKeg = {};
    state.galeri.forEach(function (g) { if (g.kegiatan) seenKeg[g.kegiatan] = true; });
    var kegList = Object.keys(seenKeg);
    var dl = $("#gl-keg-list");
    if (dl) { dl.textContent = ""; kegList.forEach(function (k) { dl.append(h("option", { value: k })); }); }
    var fSel = $("#gl-filter");
    if (fSel) {
      var curF = state.glFilter || "";
      fSel.textContent = "";
      fSel.append(h("option", { value: "" }, "Semua kegiatan"));
      kegList.forEach(function (k) { fSel.append(h("option", { value: k }, k)); });
      fSel.value = seenKeg[curF] ? curF : "";
    }
    var items = state.galeri.filter(function (g) { return !state.glFilter || g.kegiatan === state.glFilter; });
    if (!items.length) {
      listEl.append(h("p", { class: "empty card" }, "Belum ada foto kegiatan yang diunggah."));
      return;
    }
    var groups = [], gMap = {};
    items.forEach(function (g) {
      var key = g.kegiatan + "|" + g.tanggal;
      if (!gMap[key]) { gMap[key] = { kegiatan: g.kegiatan, tanggal: g.tanggal, items: [] }; groups.push(gMap[key]); }
      gMap[key].items.push(g);
    });
    groups.forEach(function (grp) {
      var grid = h("div", { class: "gl-grid" });
      grp.items.forEach(function (g) {
        var card = h("figure", { class: "gl-card" },
          h("button", {
            type: "button", class: "gl-thumb", "aria-label": "Perbesar foto: " + (g.keterangan || g.kegiatan),
            onclick: function (ev) { openPhoto({ foto_path: g.foto_path, judul: g.kegiatan + (g.keterangan ? " — " + g.keterangan : "") }, ev.currentTarget); }
          }, h("img", { src: proofUrl(g.foto_path), alt: g.keterangan || g.kegiatan, loading: "lazy" })),
          g.keterangan ? h("figcaption", { class: "gl-cap" }, g.keterangan) : null);
        if (state.staff) {
          var act = h("div", { class: "gl-act" });
          if (state.glConfirmDel === g.id) {
            act.append(
              h("button", { type: "button", class: "btn danger small", onclick: function () { deleteGaleri(g); } }, "Ya, hapus"),
              h("button", { type: "button", class: "btn ghost small", onclick: function () { state.glConfirmDel = null; renderGaleri(); } }, "Batal"));
          } else {
            act.append(h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.glConfirmDel = g.id; renderGaleri(); } }, "Hapus"));
          }
          card.append(act);
        }
        grid.append(card);
      });
      listEl.append(h("section", { class: "panel gl-group" },
        h("header", { class: "gl-head" },
          h("div", {}, h("h3", {}, grp.kegiatan), h("span", { class: "hint" }, dateLabel(grp.tanggal) + " · " + grp.items.length + " foto"))),
        grid));
    });
  }

  $("#btn-gladd").addEventListener("click", openGlForm);
  $("#gl-cancel").addEventListener("click", closeGlForm);
  $("#gl-foto").addEventListener("change", onGlFileChange);
  $("#glform").addEventListener("submit", onGaleriSubmit);
  $("#gl-filter").addEventListener("change", function (e) { state.glFilter = e.target.value; renderGaleri(); });

  // ======================================================================
  // TOKO UMKM WARGA (Buka Toko di Profil + Etalase & Order via WhatsApp)
  // ======================================================================
  state.tokoList = [];
  state.tokoProduk = [];
  state.tkLoaded = false;
  state.tkError = null;
  state.tkQ = "";
  state.tkKat = "";
  state.tkStoreFilter = "";
  state.tkProdEdit = null;
  state.tkProdPrepared = null;
  state.tkSaving = false;
  state.tkCart = [];
  var tkSeq = 0;

  function parseVarian(raw) {
    if (!raw) return [];
    var out = [];
    String(raw).split(/\r?\n/).forEach(function (line) {
      var parts = line.split("|");
      if (parts.length < 2) return;
      var label = parts[0].trim();
      var harga = parseInt(String(parts[1]).replace(/[^0-9]/g, ""), 10);
      if (label && !isNaN(harga) && harga >= 0) out.push({ label: label, harga: harga });
    });
    return out;
  }
  function minHargaProduk(p) {
    var vars = parseVarian(p && p.varian);
    if (!vars.length) return Number((p && p.harga) || 0);
    return vars.reduce(function (m, v) { return v.harga < m ? v.harga : m; }, vars[0].harga);
  }
  function updateCartBar() {
    var bar = $("#tk-cart-bar");
    if (!bar) return;
    if (!state.tkCart.length) { bar.hidden = true; return; }
    var totQty = 0, totRp = 0;
    state.tkCart.forEach(function (it) { totQty += it.qty; totRp += it.qty * it.harga; });
    bar.hidden = false;
    $("#tk-cart-count").textContent = totQty + " item di keranjang";
    $("#tk-cart-total").textContent = "Total estimasi: " + rp(totRp);
  }
  function addToCart(prod, store, varianLabel, harga, qty) {
    var key = prod.id + "|" + (varianLabel || "");
    var ex = state.tkCart.filter(function (x) { return x.key === key; })[0];
    if (ex) ex.qty = Math.min(999, ex.qty + qty);
    else state.tkCart.push({
      key: key, prodId: prod.id, tokoId: store.id,
      nama: prod.nama, varian: varianLabel || "", harga: Number(harga || 0),
      satuan: prod.satuan || "", qty: qty
    });
    updateCartBar();
    flashTemp(prod.nama + (varianLabel ? " (" + varianLabel + ")" : "") + " ditambahkan ke keranjang.", "ok");
  }
  function closeCartModal() {
    $("#tk-cart-modal").hidden = true;
    $("#tkc-body").textContent = "";
  }
  function openCartModal() {
    var modal = $("#tk-cart-modal"), body = $("#tkc-body");
    if (!modal || !body) return;
    body.textContent = "";
    if (!state.tkCart.length) {
      body.append(h("p", { class: "empty" }, "Keranjang belanja Anda masih kosong."));
      modal.hidden = false;
      return;
    }
    var storeById = {};
    (state.tokoList || []).forEach(function (t) { storeById[t.id] = t; });
    var groups = [], gMap = {};
    state.tkCart.forEach(function (it) {
      if (!gMap[it.tokoId]) { gMap[it.tokoId] = { tokoId: it.tokoId, items: [] }; groups.push(gMap[it.tokoId]); }
      gMap[it.tokoId].items.push(it);
    });
    groups.forEach(function (grp) {
      var st = storeById[grp.tokoId] || { nama_toko: "Toko UMKM", no_wa: "" };
      var box = h("div", { class: "tkc-store" },
        h("strong", { style: "display:block;margin-bottom:6px;" }, st.nama_toko + (st.alamat ? " · " + st.alamat : "")));
      var sum = 0;
      grp.items.forEach(function (it) {
        sum += it.qty * it.harga;
        box.append(h("div", { class: "tkc-item" },
          h("div", { class: "tkc-item-info" },
            h("strong", { style: "font-size:.9rem;" }, it.nama + (it.varian ? " (" + it.varian + ")" : "")),
            h("div", { class: "hint" }, rp(it.harga) + " × " + it.qty + " = " + rp(it.qty * it.harga))),
          h("div", { class: "tkc-item-ctl" },
            h("button", { type: "button", class: "btn ghost small", onclick: function () {
              if (it.qty > 1) it.qty--; else state.tkCart = state.tkCart.filter(function (x) { return x.key !== it.key; });
              updateCartBar(); openCartModal();
            } }, "-"),
            h("span", {}, String(it.qty)),
            h("button", { type: "button", class: "btn ghost small", onclick: function () {
              it.qty++; updateCartBar(); openCartModal();
            } }, "+"),
            h("button", { type: "button", class: "btn danger ghost small", onclick: function () {
              state.tkCart = state.tkCart.filter(function (x) { return x.key !== it.key; });
              updateCartBar(); openCartModal();
            } }, "×"))));
      });
      var noteInp = h("input", { type: "text", maxlength: "160", placeholder: "Catatan untuk " + st.nama_toko + " (opsional)", style: "margin-top:8px;" });
      var waBtn = h("a", { class: "btn adwa tkm-wa-btn", target: "_blank", rel: "noopener", style: "margin-top:8px;" }, "Pesan ke " + st.nama_toko + " via WhatsApp (" + rp(sum) + ")");
      function syncStoreWa() {
        var phone = waPhone62(st.no_wa);
        var pemesan = (state.wargaProfile && state.wargaProfile.nama) || (state.profile && state.profile.nama) || "";
        var alamatP = (state.wargaProfile && state.wargaProfile.gang)
          ? (state.wargaProfile.gang + (state.wargaProfile.no_rumah ? " No. " + state.wargaProfile.no_rumah : ""))
          : "";
        var lines = ["Halo *" + st.nama_toko + "*, saya mau pesan dari Portal Warga RT 007:"];
        grp.items.forEach(function (it, idx) {
          lines.push((idx + 1) + ". " + it.nama + (it.varian ? " (" + it.varian + ")" : "") + " × " + it.qty + " = " + rp(it.qty * it.harga));
        });
        lines.push("*Total estimasi: " + rp(sum) + "*");
        if (noteInp.value.trim()) lines.push("Catatan: " + noteInp.value.trim());
        if (pemesan) lines.push("Pemesan: " + pemesan + (alamatP ? " (" + alamatP + ")" : ""));
        waBtn.href = phone ? ("https://wa.me/" + phone + "?text=" + encodeURIComponent(lines.join("\n"))) : "#";
      }
      noteInp.addEventListener("input", syncStoreWa);
      syncStoreWa();
      box.append(noteInp, waBtn);
      body.append(box);
    });
    body.append(h("div", { class: "actions", style: "justify-content:flex-end;" },
      h("button", { type: "button", class: "btn danger ghost small", onclick: function () { state.tkCart = []; updateCartBar(); closeCartModal(); } }, "Kosongkan Keranjang")));
    modal.hidden = false;
  }

  function waPhone62(raw) {
    var d = String(raw || "").replace(/[^0-9]/g, "");
    if (!d) return "";
    if (d.indexOf("0") === 0) return "62" + d.slice(1);
    if (d.indexOf("62") === 0) return d;
    return "62" + d;
  }
  async function loadToko() {
    if (!sb) return;
    var my = ++tkSeq;
    try {
      var a = await sb.from("toko_umkm").select("*").order("created_at", { ascending: false });
      if (a.error) throw a.error;
      var b = await sb.from("toko_produk").select("*").order("created_at", { ascending: false });
      if (b.error) throw b.error;
      if (my !== tkSeq) return;
      state.tokoList = a.data || [];
      state.tokoProduk = b.data || [];
      state.tkError = null;
    } catch (e) {
      if (my !== tkSeq) return;
      state.tkError = e || {};
    }
    state.tkLoaded = true;
    if (activeTab() === "toko") renderToko();
    if (activeTab() === "profil") renderProfilToko();
  }
  function myToko() {
    if (!state.user) return null;
    return (state.tokoList || []).filter(function (t) { return t.owner_id === state.user.id; })[0] || null;
  }
  function closeTokoModal() {
    $("#tk-modal").hidden = true;
    $("#tkm-body").textContent = "";
  }
  function tkProdStatusClass(st) {
    if (st === "Tutup") return "st-tutup";
    if (st === "Tidak bisa DO") return "st-nodo";
    if (st === "Habis") return "st-habis";
    return "st-buka";
  }
  function openTokoModal(prod, store) {
    var modal = $("#tk-modal"), body = $("#tkm-body");
    if (!modal || !body || !prod || !store) return;
    $("#tkm-title").textContent = prod.nama;
    body.textContent = "";

    var qty = 1;
    var vars = parseVarian(prod.varian);
    var selVar = vars.length ? vars[0] : { label: "", harga: Number(prod.harga || 0) };
    var otherProds = (state.tokoProduk || []).filter(function (p) { return p.toko_id === store.id && p.aktif !== false && p.id !== prod.id; });

    var media = prod.foto_path
      ? h("img", { class: "tkm-img", src: proofUrl(prod.foto_path), alt: prod.nama })
      : h("div", { class: "tkm-img tkm-empty-img" }, "Produk UMKM");

    var priceEl = h("div", { class: "tkm-price" }, rp(selVar.harga), prod.satuan ? h("span", { class: "hint" }, " / " + prod.satuan) : null);
    var totalEl = h("strong", { class: "tkm-total-val" }, rp(selVar.harga));
    var qtyInp = h("input", { type: "number", min: "1", max: "999", value: "1", class: "tkm-qty-inp", "aria-label": "Jumlah pesanan" });
    var noteInp = h("input", { type: "text", maxlength: "160", placeholder: "Catatan (misal: pedas sedang, antar ke C8/18)" });
    var addCartBtn = h("button", { type: "button", class: "btn ghost" }, "+ Keranjang");
    var waLink = h("a", { class: "btn adwa tkm-wa-btn", target: "_blank", rel: "noopener" }, "Pesan via WhatsApp");

    var varWrap = null;
    if (vars.length) {
      varWrap = h("div", { class: "tkm-vars", role: "group", "aria-label": "Pilih varian" });
      vars.forEach(function (v) {
        var b = h("button", {
          type: "button",
          class: "tkm-var-btn" + (v === selVar ? " active" : ""),
          onclick: function () {
            selVar = v;
            Array.prototype.forEach.call(varWrap.children, function (c) { c.classList.remove("active"); });
            b.classList.add("active");
            priceEl.firstChild.textContent = rp(selVar.harga);
            syncOrder();
          }
        }, v.label + " · " + rp(v.harga));
        varWrap.append(b);
      });
    }

    function syncOrder() {
      var q = Math.max(1, Math.min(999, parseInt(qtyInp.value, 10) || 1));
      qty = q;
      qtyInp.value = String(q);
      var tot = q * Number(selVar.harga || 0);
      totalEl.textContent = rp(tot);
      var phone = waPhone62(store.no_wa);
      var pemesan = (state.wargaProfile && state.wargaProfile.nama) || (state.profile && state.profile.nama) || "";
      var alamatPemesan = (state.wargaProfile && state.wargaProfile.gang)
        ? (state.wargaProfile.gang + (state.wargaProfile.no_rumah ? " No. " + state.wargaProfile.no_rumah : ""))
        : "";
      var lines = [
        "Halo *" + store.nama_toko + "*, saya mau pesan dari Portal Warga RT 007:",
        "• Produk: " + prod.nama + (selVar.label ? " (" + selVar.label + ")" : ""),
        "• Jumlah: " + q + (prod.satuan ? " " + prod.satuan : ""),
        "• Harga satuan: " + rp(selVar.harga),
        "• *Total estimasi: " + rp(tot) + "*"
      ];
      if (noteInp.value.trim()) lines.push("• Catatan: " + noteInp.value.trim());
      if (pemesan) lines.push("• Pemesan: " + pemesan + (alamatPemesan ? " (" + alamatPemesan + ")" : ""));
      waLink.href = phone ? ("https://wa.me/" + phone + "?text=" + encodeURIComponent(lines.join("\n"))) : "#";
    }
    addCartBtn.addEventListener("click", function () {
      addToCart(prod, store, selVar.label, selVar.harga, qty);
      closeTokoModal();
    });

    var qtyWrap = h("div", { class: "tkm-qty-row" },
      h("span", {}, "Jumlah:"),
      h("div", { class: "tkm-qty-ctl" },
        h("button", { type: "button", class: "btn ghost small", onclick: function () { qtyInp.value = String(Math.max(1, qty - 1)); syncOrder(); } }, "-"),
        qtyInp,
        h("button", { type: "button", class: "btn ghost small", onclick: function () { qtyInp.value = String(qty + 1); syncOrder(); } }, "+")));
    qtyInp.addEventListener("input", syncOrder);
    noteInp.addEventListener("input", syncOrder);
    syncOrder();

    var pStatus = prod.status || "Buka";
    var info = h("div", { class: "tkm-info" },
      h("div", { class: "tkm-badges" },
        h("span", { class: "chip" }, prod.kategori || store.kategori || "UMKM"),
        h("span", { class: "tk-card-status " + tkProdStatusClass(pStatus), style: "position:static;" }, pStatus),
        store.promo_aktif && store.promo_teks ? h("span", { class: "tk-promo-badge" }, store.promo_teks) : null),
      priceEl,
      h("p", { class: "hint", style: "margin:4px 0 8px;" }, "Toko: ", h("strong", {}, store.nama_toko), store.alamat ? " · " + store.alamat : ""),
      prod.deskripsi ? h("p", { class: "tkm-desc" }, prod.deskripsi) : null,
      varWrap ? h("div", {}, h("span", { class: "hint" }, "Pilih varian:"), varWrap) : null,
      qtyWrap,
      h("div", { class: "field", style: "margin-top:8px;" }, h("label", {}, "Catatan untuk penjual (opsional)"), noteInp),
      h("div", { class: "tkm-total" }, h("span", {}, "Total Estimasi"), totalEl),
      h("p", { class: "hint", style: "margin:6px 0 10px;" }, "Transaksi & pembayaran langsung ke pemilik toko. Portal warga tidak menarik biaya."),
      h("div", { class: "tkm-actions" }, addCartBtn, waLink));

    body.append(h("div", { class: "tkm-layout" }, media, info));

    if (otherProds.length) {
      var listOther = h("div", { class: "tkm-other-list" });
      otherProds.slice(0, 8).forEach(function (op) {
        listOther.append(h("button", {
          type: "button", class: "chipbtn",
          onclick: function () { openTokoModal(op, store); }
        }, op.nama + " (" + rp(op.harga) + ")"));
      });
      body.append(h("div", { class: "tkm-other" },
        h("p", { class: "hint", style: "margin:12px 0 6px;" }, "Produk lain dari " + store.nama_toko + ":"),
        listOther));
    }
    modal.hidden = false;
  }

  function renderToko() {
    var err = $("#tk-err"), grid = $("#tk-grid");
    var promoWrap = $("#tk-promo-wrap"), promoScroll = $("#tk-promo-scroll");
    var actStore = $("#tk-active-store");
    var btnMine = $("#btn-tk-open-mine");
    if (btnMine) btnMine.hidden = !state.signedIn;
    if (!grid) return;
    grid.textContent = "";
    promoScroll.textContent = "";

    if (state.tkError) {
      var c = state.tkError.code;
      err.textContent = (c === "42P01" || c === "PGRST205")
        ? "Fitur Toko UMKM belum diaktifkan. Jalankan supabase-toko-umkm.sql di SQL Editor Supabase."
        : errText(state.tkError, "Gagal memuat data Toko UMKM.");
      err.hidden = false;
      promoWrap.hidden = true;
      return;
    }
    err.hidden = true;
    if (!state.tkLoaded) {
      promoWrap.hidden = true;
      grid.append(h("p", { class: "empty card" }, "Memuat produk UMKM warga..."));
      return;
    }

    var storeById = {};
    var activeStores = (state.tokoList || []).filter(function (t) { return t.aktif !== false; });
    activeStores.forEach(function (t) { storeById[t.id] = t; });

    var promoItems = [];
    (state.tokoProduk || []).forEach(function (p) {
      var st = storeById[p.toko_id];
      if (!st || p.aktif === false) return;
      if (p.promo_aktif || (st.promo_aktif && (st.promo_teks || "").trim())) {
        promoItems.push({ prod: p, store: st, label: p.promo_aktif ? (p.promo_teks || "Promo") : st.promo_teks });
      }
    });
    var prodStorePromo = {};
    promoItems.forEach(function (it) { prodStorePromo[it.store.id] = true; });
    activeStores.forEach(function (st) {
      if (!prodStorePromo[st.id] && st.promo_aktif && (st.promo_teks || "").trim()) {
        promoItems.push({ prod: null, store: st, label: st.promo_teks });
      }
    });
    promoWrap.hidden = !promoItems.length;
    promoItems.forEach(function (it) {
      var st = it.store, p = it.prod;
      var active = !p && state.tkStoreFilter === st.id;
      var imgPath = (p && p.foto_path) || st.foto_path;
      var thumb = imgPath
        ? h("img", { src: proofUrl(imgPath), alt: p ? p.nama : st.nama_toko, loading: "lazy" })
        : h("div", { class: "tk-no-img" }, ((p ? p.nama : st.nama_toko) || "P").slice(0, 1).toUpperCase());
      promoScroll.append(h("button", {
        type: "button",
        class: "tk-flash-card" + (active ? " active" : ""),
        onclick: function () {
          if (p) openTokoModal(p, st);
          else { state.tkStoreFilter = active ? "" : st.id; renderToko(); }
        }
      },
        h("div", { class: "tk-thumb" },
          thumb,
          h("span", { class: "tk-flash-store" }, st.nama_toko),
          h("span", { class: "tk-flash-pct" }, "PROMO")),
        h("div", { class: "tk-flash-body" },
          h("div", { class: "tk-flash-price" }, p ? rp(minHargaProduk(p)) : st.nama_toko),
          h("div", { class: "tk-flash-pill" }, it.label || "SEDANG PROMO"))));
    });

    if (state.tkStoreFilter && storeById[state.tkStoreFilter]) {
      var selSt = storeById[state.tkStoreFilter];
      actStore.hidden = false;
      actStore.textContent = "";
      actStore.append(
        h("span", { class: "chip" }, "Menampilkan toko: " + selSt.nama_toko),
        h("button", { type: "button", class: "btn ghost small", onclick: function () { state.tkStoreFilter = ""; renderToko(); } }, "Tampilkan semua toko"));
    } else {
      actStore.hidden = true;
    }

    var q = (state.tkQ || "").trim().toLowerCase();
    var kat = state.tkKat || "";
    var prods = (state.tokoProduk || []).filter(function (p) {
      if (p.aktif === false) return false;
      var st = storeById[p.toko_id];
      if (!st) return false;
      if (state.tkStoreFilter && st.id !== state.tkStoreFilter) return false;
      if (kat && p.kategori !== kat && st.kategori !== kat) return false;
      if (q && (p.nama + " " + (p.deskripsi || "") + " " + st.nama_toko + " " + (st.alamat || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });

    var prodStoreIds = {};
    prods.forEach(function (p) { prodStoreIds[p.toko_id] = true; });
    var storesWithoutProds = activeStores.filter(function (st) {
      if (prodStoreIds[st.id]) return false;
      if (state.tkStoreFilter && st.id !== state.tkStoreFilter) return false;
      if (kat && st.kategori !== kat) return false;
      if (q && (st.nama_toko + " " + (st.deskripsi || "") + " " + st.nama_pemilik + " " + (st.alamat || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });

    if (!prods.length && !storesWithoutProds.length) {
      grid.append(h("p", { class: "empty card" }, (state.tokoList || []).length || (state.tokoProduk || []).length
        ? "Tidak ada toko atau produk yang cocok dengan pencarian Anda."
        : "Belum ada toko UMKM. Warga yang sudah masuk dapat membuka toko di halaman Profil Saya."));
      return;
    }

    prods.forEach(function (p) {
      var st = storeById[p.toko_id];
      var thumb = p.foto_path
        ? h("img", { src: proofUrl(p.foto_path), alt: p.nama, loading: "lazy" })
        : (st.foto_path
          ? h("img", { src: proofUrl(st.foto_path), alt: st.nama_toko, loading: "lazy" })
          : h("div", { class: "tk-no-img" }, (p.nama || "U").slice(0, 1).toUpperCase()));
      var pStatus = p.status || "Buka";
      var pPromoLabel = p.promo_aktif ? (p.promo_teks || "Promo") : (st.promo_aktif && st.promo_teks ? "Promo" : "");
      var card = h("article", { class: "tk-card", onclick: function () { openTokoModal(p, st); } },
        h("div", { class: "tk-thumb" },
          thumb,
          pPromoLabel ? h("span", { class: "tk-card-promo" }, pPromoLabel) : null,
          h("span", { class: "tk-card-status " + tkProdStatusClass(pStatus) }, pStatus)),
        h("div", { class: "tk-card-body" },
          h("h3", { class: "tk-card-title" }, p.nama),
          h("div", { class: "tk-card-price" }, rp(minHargaProduk(p))),
          h("p", { class: "tk-card-store" }, st.nama_toko)));
      grid.append(card);
    });

    updateCartBar();

    storesWithoutProds.forEach(function (st) {
      var thumb = st.foto_path
        ? h("img", { src: proofUrl(st.foto_path), alt: st.nama_toko, loading: "lazy" })
        : h("div", { class: "tk-no-img" }, (st.nama_toko || "T").slice(0, 1).toUpperCase());
      var phone = waPhone62(st.no_wa);
      var waHref = phone ? ("https://wa.me/" + phone + "?text=" + encodeURIComponent("Halo *" + st.nama_toko + "*, saya lihat toko Anda di Portal Warga RT 007.")) : "#";
      var card = h("a", { class: "tk-card tk-card-link", href: waHref, target: "_blank", rel: "noopener" },
        h("div", { class: "tk-thumb" },
          thumb,
          st.promo_aktif && st.promo_teks ? h("span", { class: "tk-card-promo" }, "Promo") : null),
        h("div", { class: "tk-card-body" },
          h("h3", { class: "tk-card-title" }, st.nama_toko),
          h("div", { class: "tk-card-price" }, "Chat WhatsApp"),
          h("p", { class: "tk-card-store" }, st.nama_pemilik)));
      grid.append(card);
    });
  }

  function resetPtkProdForm() {
    state.tkProdEdit = null;
    state.tkProdPrepared = null;
    if ($("#ptk-prod-form")) $("#ptk-prod-form").reset();
    if ($("#ptkp-preview")) { $("#ptkp-preview").hidden = true; $("#ptkp-preview").removeAttribute("src"); }
    if ($("#ptkp-foto-info")) $("#ptkp-foto-info").textContent = "";
    if ($("#ptkp-promo-field")) $("#ptkp-promo-field").hidden = true;
    if ($("#ptkp-msg")) $("#ptkp-msg").textContent = "";
    if ($("#ptk-prod-title")) $("#ptk-prod-title").textContent = "Tambah Produk";
  }
  function openPtkStoreForm() {
    var st = myToko();
    var wp = state.wargaProfile;
    $("#ptk-nama").value = st ? st.nama_toko : "";
    $("#ptk-pemilik").value = st ? st.nama_pemilik : ((wp && wp.nama) || (state.profile && state.profile.nama) || "");
    $("#ptk-wa").value = st ? st.no_wa : ((wp && wp.no_telepon) || "");
    $("#ptk-alamat").value = st ? (st.alamat || "") : (wp && wp.gang ? (wp.gang + (wp.no_rumah ? " No. " + wp.no_rumah : "")) : "");
    $("#ptk-kat").value = st ? (st.kategori || "Makanan & Minuman") : "Makanan & Minuman";
    $("#ptk-promo-aktif").checked = !!(st && st.promo_aktif);
    $("#ptk-promo-teks").value = st ? (st.promo_teks || "") : "";
    $("#ptk-promo-field").hidden = !$("#ptk-promo-aktif").checked;
    $("#ptk-desk").value = st ? (st.deskripsi || "") : "";
    state.tkStorePrepared = null;
    $("#ptk-foto").value = "";
    $("#ptk-foto-info").innerHTML = "Setelah Simpan Toko, klik tombol <strong>Tambah Produk</strong> untuk memasukkan foto &amp; harga produk/jasa Anda.";
    if (st && st.foto_path) { $("#ptk-preview").src = proofUrl(st.foto_path); $("#ptk-preview").hidden = false; }
    else { $("#ptk-preview").hidden = true; $("#ptk-preview").removeAttribute("src"); }
    $("#ptk-msg").textContent = "";
    $("#ptk-form").hidden = false;
    $("#ptk-prod-form").hidden = true;
    $("#ptk-nama").focus();
  }
  function openPtkProdForm(prod) {
    resetPtkProdForm();
    state.tkProdEdit = prod || null;
    $("#ptk-prod-title").textContent = prod ? "Ubah Produk" : "Tambah Produk";
    if (prod) {
      $("#ptkp-nama").value = prod.nama || "";
      $("#ptkp-kat").value = prod.kategori || "Makanan & Minuman";
      $("#ptkp-harga").value = prod.harga != null ? String(prod.harga) : "";
      $("#ptkp-satuan").value = prod.satuan || "";
      $("#ptkp-status").value = prod.status || "Buka";
      $("#ptkp-promo-aktif").checked = !!prod.promo_aktif;
      $("#ptkp-promo-teks").value = prod.promo_teks || "";
      $("#ptkp-promo-field").hidden = !$("#ptkp-promo-aktif").checked;
      $("#ptkp-varian").value = prod.varian || "";
      $("#ptkp-desk").value = prod.deskripsi || "";
      if (prod.foto_path) { $("#ptkp-preview").src = proofUrl(prod.foto_path); $("#ptkp-preview").hidden = false; }
    }
    $("#ptk-prod-form").hidden = false;
    $("#ptk-form").hidden = true;
    $("#ptkp-nama").focus();
  }
  function renderProfilToko() {
    var sec = $("#prof-toko-panel");
    if (!sec) return;
    sec.hidden = !state.signedIn;
    if (!state.signedIn) return;

    var st = myToko();
    var info = $("#ptk-store-info"), prodList = $("#ptk-prod-list");
    var btnOpen = $("#btn-ptk-open"), btnAddP = $("#btn-ptk-addprod");
    info.textContent = "";
    prodList.textContent = "";

    if (!st) {
      btnOpen.textContent = "Buka Toko";
      btnAddP.hidden = true;
      info.append(h("p", { class: "hint" }, "Anda belum memiliki toko UMKM. Klik \"Buka Toko\" untuk mulai memajang produk atau jasa Anda."));
      return;
    }

    btnOpen.textContent = "Edit Toko / Promo";
    btnAddP.hidden = false;
    info.append(h("div", { class: "pjcard " + (st.aktif ? "kembali" : "") },
      h("div", { class: "pjtop" },
        h("strong", { class: "pjtitle" }, st.nama_toko),
        h("span", { class: "pjbadge " + (st.aktif ? "kembali" : "") }, st.aktif ? "Toko Aktif" : "Toko Tutup")),
      h("p", { class: "hint" }, "Pemilik: " + st.nama_pemilik + " · WA: " + st.no_wa + (st.alamat ? " · " + st.alamat : "")),
      st.promo_aktif && st.promo_teks ? h("p", { class: "hint", style: "color:var(--o);" }, "Promo aktif: " + st.promo_teks) : null,
      h("div", { class: "rowact left", style: "margin-top:6px;" },
        h("button", {
          type: "button", class: "btn ghost small",
          onclick: async function () {
            await sb.from("toko_umkm").update({ aktif: !st.aktif, updated_at: new Date().toISOString() }).eq("id", st.id);
            await loadToko();
          }
        }, st.aktif ? "Tutup Toko Sementara" : "Buka Kembali Toko"),
        h("button", { type: "button", class: "btn ghost small", onclick: function () { goTab("toko"); } }, "Lihat di Halaman Toko"))));

    var myProds = (state.tokoProduk || []).filter(function (p) { return p.toko_id === st.id; });
    if (!myProds.length) {
      prodList.className = "";
      prodList.append(h("p", { class: "hint" }, "Belum ada produk. Klik \"Tambah Produk\" untuk menambahkan barang/jasa."));
    } else {
      prodList.className = "ptk-prod-grid";
      myProds.forEach(function (p) {
        var stSel = h("select", { class: "rsel", "aria-label": "Status produk " + p.nama },
          h("option", { value: "Buka" }, "Buka"),
          h("option", { value: "Tutup" }, "Tutup"),
          h("option", { value: "Tidak bisa DO" }, "Tidak bisa DO"),
          h("option", { value: "Habis" }, "Habis"));
        stSel.value = p.status || "Buka";
        stSel.addEventListener("change", async function () {
          await sb.from("toko_produk").update({ status: stSel.value, updated_at: new Date().toISOString() }).eq("id", p.id);
          await loadToko();
        });
        var thumb = p.foto_path
          ? h("img", { src: proofUrl(p.foto_path), alt: p.nama, loading: "lazy" })
          : h("div", { class: "tk-no-img" }, (p.nama || "P").slice(0, 1).toUpperCase());
        var pStatus = p.status || "Buka";
        prodList.append(h("article", { class: "ptk-prod-card" },
          h("div", { class: "tk-thumb" },
            thumb,
            h("span", { class: "tk-card-status " + tkProdStatusClass(pStatus) }, pStatus)),
          h("div", { class: "ptk-prod-body" },
            h("h4", { class: "tk-card-title" }, p.nama),
            h("div", { class: "tk-card-price" }, rp(p.harga), p.satuan ? h("span", { class: "hint" }, " / " + p.satuan) : null),
            stSel,
            h("div", { class: "ptk-prod-acts" },
              h("button", { type: "button", class: "btn ghost small", onclick: function () { openPtkProdForm(p); } }, "Ubah"),
              h("button", {
                type: "button", class: "btn ghost small",
                onclick: async function () {
                  await sb.from("toko_produk").update({ aktif: !p.aktif, updated_at: new Date().toISOString() }).eq("id", p.id);
                  await loadToko();
                }
              }, p.aktif ? "Sembunyi" : "Tampil"),
              h("button", {
                type: "button", class: "btn danger ghost small",
                onclick: async function () {
                  await sb.from("toko_produk").delete().eq("id", p.id);
                  if (p.foto_path) { try { await sb.storage.from(BUCKET).remove([p.foto_path]); } catch (_) {} }
                  await loadToko();
                }
              }, "Hapus")))));
      });
    }
  }

  $("#btn-tk-open-mine").addEventListener("click", function () {
    goTab("profil");
    setTimeout(function () { var el = $("#prof-toko-panel"); if (el) el.scrollIntoView({ behavior: "smooth" }); }, 120);
  });
  $("#tk-q").addEventListener("input", function (e) { state.tkQ = e.target.value; renderToko(); });
  $("#tk-kat").addEventListener("change", function (e) { state.tkKat = e.target.value; renderToko(); });
  $("#tkm-close").addEventListener("click", closeTokoModal);
  $("#tk-modal").addEventListener("click", function (e) { if (e.target === e.currentTarget) closeTokoModal(); });
  $("#btn-tk-cart").addEventListener("click", openCartModal);
  $("#tkc-close").addEventListener("click", closeCartModal);
  $("#tk-cart-modal").addEventListener("click", function (e) { if (e.target === e.currentTarget) closeCartModal(); });
  $("#btn-ptk-open").addEventListener("click", openPtkStoreForm);
  $("#ptk-cancel").addEventListener("click", function () { $("#ptk-form").hidden = true; });
  $("#ptk-promo-aktif").addEventListener("change", function () { $("#ptk-promo-field").hidden = !$("#ptk-promo-aktif").checked; });
  $("#ptkp-promo-aktif").addEventListener("change", function () { $("#ptkp-promo-field").hidden = !$("#ptkp-promo-aktif").checked; });
  $("#btn-ptk-addprod").addEventListener("click", function () { openPtkProdForm(null); });
  $("#ptkp-cancel").addEventListener("click", function () { resetPtkProdForm(); $("#ptk-prod-form").hidden = true; });
  $("#ptk-foto").addEventListener("change", async function (e) {
    var f = e.target.files && e.target.files[0];
    var info = $("#ptk-foto-info"), prev = $("#ptk-preview");
    state.tkStorePrepared = null;
    if (!f) { prev.hidden = true; return; }
    var type = fileType(f);
    if (!type || type.indexOf("image/") !== 0) { info.textContent = "Gunakan foto JPG, PNG, atau WebP."; return; }
    info.textContent = "Mengompres foto toko...";
    try {
      var prep = await prepareFile(f, type, { max: 800, targetBytes: 150 * 1024 });
      state.tkStorePrepared = prep;
      prev.src = URL.createObjectURL(prep.blob);
      prev.hidden = false;
      info.textContent = "Foto toko siap diunggah (" + Math.round(prep.blob.size / 1024) + " KB)";
    } catch (err) {
      info.textContent = errText(err, "Gagal mengompres foto.");
    }
  });
  $("#ptkp-foto").addEventListener("change", async function (e) {
    var f = e.target.files && e.target.files[0];
    var info = $("#ptkp-foto-info"), prev = $("#ptkp-preview");
    state.tkProdPrepared = null;
    if (!f) { prev.hidden = true; info.textContent = ""; return; }
    var type = fileType(f);
    if (!type || type.indexOf("image/") !== 0) { info.textContent = "Gunakan foto JPG, PNG, atau WebP."; return; }
    info.textContent = "Mengompres foto...";
    try {
      var prep = await prepareFile(f, type, { max: 800, targetBytes: 150 * 1024 });
      state.tkProdPrepared = prep;
      prev.src = URL.createObjectURL(prep.blob);
      prev.hidden = false;
      info.textContent = "Siap diunggah (" + Math.round(prep.blob.size / 1024) + " KB)";
    } catch (err) {
      info.textContent = errText(err, "Gagal mengompres foto.");
    }
  });
  $("#ptk-form").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    if (!sb || !state.signedIn || !state.user || state.tkSaving) return;
    var nama = $("#ptk-nama").value.trim();
    var pemilik = $("#ptk-pemilik").value.trim();
    var wa = $("#ptk-wa").value.trim();
    var msg = $("#ptk-msg");
    if (!nama) { msg.textContent = "Nama toko wajib diisi."; return; }
    if (!pemilik) { msg.textContent = "Nama pemilik wajib diisi."; return; }
    if (digits(wa).length < 8) { msg.textContent = "Nomor WhatsApp tidak valid."; return; }
    state.tkSaving = true;
    var btn = $("#ptk-save"); btn.disabled = true; btn.textContent = "Menyimpan...";
    var uploadedPath = null;
    try {
      var st = myToko();
      var fotoPath = st ? (st.foto_path || null) : null;
      var file = $("#ptk-foto").files && $("#ptk-foto").files[0];
      if (file) {
        var type = fileType(file);
        var prep = state.tkStorePrepared || await prepareFile(file, type, { max: 800, targetBytes: 150 * 1024 });
        uploadedPath = "toko/" + state.user.id + "/" + (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now())) + "." + TYPE_EXT[prep.type];
        var up = await sb.storage.from(BUCKET).upload(uploadedPath, prep.blob, { contentType: prep.type, cacheControl: "31536000", upsert: false });
        if (up.error) throw up.error;
        fotoPath = uploadedPath;
      }
      var payload = {
        owner_id: state.user.id,
        nama_toko: nama,
        nama_pemilik: pemilik,
        no_wa: wa,
        alamat: $("#ptk-alamat").value.trim() || null,
        kategori: $("#ptk-kat").value || "Makanan & Minuman",
        promo_aktif: $("#ptk-promo-aktif").checked,
        promo_teks: $("#ptk-promo-aktif").checked ? ($("#ptk-promo-teks").value.trim() || null) : null,
        deskripsi: $("#ptk-desk").value.trim() || null,
        foto_path: fotoPath,
        updated_at: new Date().toISOString()
      };
      var r = st
        ? await sb.from("toko_umkm").update(payload).eq("id", st.id).select()
        : await sb.from("toko_umkm").insert(payload).select();
      if (r.error) throw r.error;
      if (st && uploadedPath && st.foto_path && st.foto_path !== uploadedPath) {
        try { await sb.storage.from(BUCKET).remove([st.foto_path]); } catch (_) {}
      }
      $("#ptk-form").hidden = true;
      flashTemp("Data toko berhasil disimpan. Silakan tambah produk Anda.", "ok");
      await loadToko();
      if (!st) openPtkProdForm(null);
    } catch (e) {
      if (uploadedPath) { try { await sb.storage.from(BUCKET).remove([uploadedPath]); } catch (_) {} }
      var c = e && e.code;
      msg.textContent = (c === "42P01" || c === "PGRST205")
        ? "Tabel toko_umkm belum dibuat. Jalankan supabase-toko-umkm.sql di SQL Editor Supabase."
        : (c === "42501"
          ? "Izin akses ditolak Supabase (42501). Jalankan ulang supabase-toko-umkm.sql di SQL Editor Supabase agar hak akses warga aktif."
          : errText(e, "Gagal menyimpan toko."));
    } finally {
      state.tkSaving = false; btn.disabled = false; btn.textContent = "Simpan Toko";
    }
  });
  $("#ptk-prod-form").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var st = myToko();
    if (!sb || !st || !state.user || state.tkSaving) return;
    var nama = $("#ptkp-nama").value.trim();
    var harga = parseInt($("#ptkp-harga").value, 10);
    var msg = $("#ptkp-msg");
    if (!nama) { msg.textContent = "Nama produk wajib diisi."; return; }
    if (isNaN(harga) || harga < 0) { msg.textContent = "Harga produk tidak valid."; return; }
    state.tkSaving = true;
    var btn = $("#ptkp-save"); btn.disabled = true; btn.textContent = "Menyimpan...";
    var uploadedPath = null;
    try {
      var ed = state.tkProdEdit;
      var fotoPath = ed ? (ed.foto_path || null) : null;
      var file = $("#ptkp-foto").files && $("#ptkp-foto").files[0];
      if (file) {
        var type = fileType(file);
        var prep = state.tkProdPrepared || await prepareFile(file, type, { max: 800, targetBytes: 150 * 1024 });
        uploadedPath = "toko/" + state.user.id + "/" + (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now())) + "." + TYPE_EXT[prep.type];
        var up = await sb.storage.from(BUCKET).upload(uploadedPath, prep.blob, { contentType: prep.type, cacheControl: "31536000", upsert: false });
        if (up.error) throw up.error;
        fotoPath = uploadedPath;
      }
      var row = {
        toko_id: st.id,
        owner_id: state.user.id,
        nama: nama,
        kategori: $("#ptkp-kat").value || "Makanan & Minuman",
        harga: harga,
        satuan: $("#ptkp-satuan").value.trim() || null,
        status: $("#ptkp-status").value || "Buka",
        promo_aktif: $("#ptkp-promo-aktif").checked,
        promo_teks: $("#ptkp-promo-aktif").checked ? ($("#ptkp-promo-teks").value.trim() || null) : null,
        varian: $("#ptkp-varian").value.trim() || null,
        deskripsi: $("#ptkp-desk").value.trim() || null,
        foto_path: fotoPath,
        updated_at: new Date().toISOString()
      };
      var r = ed
        ? await sb.from("toko_produk").update(row).eq("id", ed.id).select()
        : await sb.from("toko_produk").insert(row).select();
      if (r.error) throw r.error;
      if (ed && uploadedPath && ed.foto_path && ed.foto_path !== uploadedPath) {
        try { await sb.storage.from(BUCKET).remove([ed.foto_path]); } catch (_) {}
      }
      resetPtkProdForm();
      $("#ptk-prod-form").hidden = true;
      flashTemp("Produk berhasil disimpan.", "ok");
      await loadToko();
    } catch (e) {
      if (uploadedPath) { try { await sb.storage.from(BUCKET).remove([uploadedPath]); } catch (_) {} }
      msg.textContent = errText(e, "Gagal menyimpan produk.");
    } finally {
      state.tkSaving = false; btn.disabled = false; btn.textContent = "Simpan Produk";
    }
  });

  // Tema Dark / Light Mode (tersimpan di localStorage)
  function applyTheme(mode) {
    var isLight = mode === "light";
    document.body.classList.toggle("hero-theme", !isLight);
    var sun = $("#theme-ico-sun"), moon = $("#theme-ico-moon"), lbl = $("#theme-label"), btn = $("#btn-theme");
    if (sun) sun.hidden = isLight;
    if (moon) moon.hidden = !isLight;
    if (lbl) lbl.textContent = isLight ? "Dark" : "Light";
    if (btn) btn.setAttribute("aria-label", isLight ? "Aktifkan Dark Mode" : "Aktifkan Light Mode");
  }
  try {
    var savedTheme = localStorage.getItem("rt007_theme") || "dark";
    applyTheme(savedTheme);
  } catch (e) { applyTheme("dark"); }
  if ($("#btn-theme")) {
    $("#btn-theme").addEventListener("click", function () {
      var next = document.body.classList.contains("hero-theme") ? "light" : "dark";
      applyTheme(next);
      try { localStorage.setItem("rt007_theme", next); } catch (e) {}
    });
  }

  // Panel Unduh APK Android: selalu muncul saat buka/refresh web selama belum Sign In
  (function initApkModal() {
    var modal = $("#apk-modal");
    if (!modal) return;
    var cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) return;
    var dl = $("#apk-download");
    if (dl) {
      var rawApk = (conf && conf.APK_URL) || "wargaseven.apk";
      try { dl.href = new URL(rawApk, window.location.href).href; } catch (e) { dl.href = rawApk; }
      dl.setAttribute("download", "wargaseven.apk");
    }
    function closeApk() { modal.hidden = true; }
    $("#apk-close").addEventListener("click", closeApk);
    if ($("#btn-apk-open")) {
      $("#btn-apk-open").addEventListener("click", function () { modal.hidden = false; });
    }
    modal.addEventListener("click", function (e) { if (e.target === e.currentTarget) closeApk(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) closeApk(); });
    if (!sb || !sb.auth || !sb.auth.getSession) {
      modal.hidden = false;
      return;
    }
    sb.auth.getSession().then(function (res) {
      var hasUser = !!(res && res.data && res.data.session && res.data.session.user);
      if (!hasUser) modal.hidden = false;
    }).catch(function () {
      modal.hidden = false;
    });
  })();

  resetPrForm();
  resetIvForm();
  renderAll();
  initLiveInfo();
  initWebAnalytics();

  if (!sb) {
    flash(configured
      ? "Pustaka Supabase gagal dimuat. Periksa koneksi internet lalu muat ulang halaman."
      : "Portal belum dikonfigurasi. Isi file config.js dengan Project URL dan kunci dari Supabase (lihat README.md).", "err");
    applyAuthUi();
    return;
  }
  sb.auth.onAuthStateChange(function (event, session) {
    // Jangan memanggil Supabase langsung di dalam callback ini.
    setTimeout(function () { refreshAuth(session); }, 0);
  });
  loadAll();
  loadBerita();
  loadTahap3();
  initPushNotifications();
  initRondaSync();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && !state.saving && !state.editing && !state.bSaving && !state.bEdit) { loadAll(); loadBerita(); }
    if (document.visibilityState === "visible" && tahap3Idle()) loadTahap3();
    if (document.visibilityState === "visible" && canAturRonda() && state.pKey && !pDirty() && !state.pSaving) loadAtur();
  });
})();
