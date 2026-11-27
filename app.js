(() => {
  "use strict";

  // Shared helpers keep display formatting and input guards consistent across all tools.
  const byId = (id) => document.getElementById(id);
  const readNumber = (id) => {
    const value = Number(byId(id).value);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const formatMoney = (value, digits = 2) => `₹${Number.isFinite(value) ? value.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "—"}`;
  const setText = (id, value) => { byId(id).textContent = value; };
  let toastTimer;
  let deferredInstallPrompt = null;
  const defaultCartItems = [
    { id: 1, name: "School supplies", price: 650, type: "need" },
    { id: 2, name: "Vegetables", price: 200, type: "need" },
    { id: 3, name: "Treat snack", price: 200, type: "want" }
  ];
  let cartItems = defaultCartItems.map((item) => ({ ...item }));
  let nextCartItemId = 4;
  const watchStorageKey = "smart-buyer-price-watch-v1";
  let watchlist = [];
  let selectedWatchId = null;
  let watchStorageWarning = "";
  let marketplacePotentialSavings = 0;
  let couponPotentialSavings = 0;
  let aiChatMessages = [];
  let aiChatGeneration = 0;
  let aiQuoteGeneration = 0;
  let aiNegotiationGeneration = 0;

  function createDefaultWatchlist() {
    return [{
      id: "sample-headphones",
      name: "Wireless headphones",
      store: "Electronics store",
      url: "",
      current: 7799,
      target: 7500,
      history: [
        { date: "2026-09-01", price: 8999 },
        { date: "2026-10-10", price: 8499 },
        { date: "2026-11-27", price: 7799 }
      ]
    }];
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    setText("toastMessage", message);
    const toast = byId("toast");
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add("visible"));
    toastTimer = window.setTimeout(hideToast, 5200);
  }

  function hideToast() {
    const toast = byId("toast");
    toast.classList.remove("visible");
    window.setTimeout(() => { if (!toast.classList.contains("visible")) toast.hidden = true; }, 220);
  }

  function getProducts() {
    const unit = byId("measurementUnit").value;
    const products = ["A", "B"].map((suffix) => {
      const sticker = readNumber(`price${suffix}`);
      const discount = clamp(readNumber(`discount${suffix}`), 0, 100);
      const fee = readNumber(`fee${suffix}`);
      const quantity = readNumber(`quantity${suffix}`);
      const net = sticker * (1 - discount / 100) + fee;
      const perUnit = quantity > 0 ? net / quantity : null;
      return { suffix, net, perUnit, quantity, unit, brand: byId(`brand${suffix}`).value.trim() || `Option ${suffix}` };
    });
    return products;
  }

  // Tool 1: the net cost includes discount and fees; the comparison never mixes measurement units.
  function calculateUnitPrices() {
    const unit = byId("measurementUnit").value;
    const unitLabel = unit === "pieces" ? "piece" : unit;
    document.querySelectorAll(".unit-abbr").forEach((node) => { node.textContent = unitLabel; });
    const [a, b] = getProducts();
    [a, b].forEach((product) => {
      setText(`net${product.suffix}`, formatMoney(product.net));
      setText(`unit${product.suffix}`, product.perUnit === null ? "Enter quantity" : `${formatMoney(product.perUnit, 4)} / ${unitLabel}`);
    });

    const valid = a.perUnit !== null && b.perUnit !== null;
    const tie = valid && Math.abs(a.perUnit - b.perUnit) < 1e-9;
    const winner = valid && !tie ? (a.perUnit < b.perUnit ? a : b) : null;
    [a, b].forEach((product) => {
      const isWinner = Boolean(winner && winner.suffix === product.suffix);
      byId(`optionCard${product.suffix}`).classList.toggle("winner", isWinner);
      byId(`badge${product.suffix}`).hidden = !isWinner;
    });

    const maxUnit = valid ? Math.max(a.perUnit, b.perUnit, Number.EPSILON) : 1;
    byId("priceBarA").style.width = `${valid ? Math.max(3, (a.perUnit / maxUnit) * 100) : 0}%`;
    byId("priceBarB").style.width = `${valid ? Math.max(3, (b.perUnit / maxUnit) * 100) : 0}%`;
    byId("priceBarA").classList.toggle("secondary", Boolean(winner && winner.suffix !== "A"));
    byId("priceBarB").classList.toggle("secondary", Boolean(winner && winner.suffix !== "B"));

    if (!valid) {
      setText("unitWinner", "Add a quantity above zero to compare these options.");
      setText("unitSaving", "Both products need a valid net quantity.");
      setText("smartSavingsValue", "—");
      setText("smartSavingsMeta", "Enter both quantities to discover savings");
      byId("savingsPill").classList.remove("savings-active");
      return;
    }
    if (tie) {
      setText("unitWinner", "A perfect tie. Both options cost the same per unit.");
      setText("unitSaving", `Each costs ${formatMoney(a.perUnit, 4)} per ${unitLabel}.`);
      setText("smartSavingsValue", "₹0.00");
      setText("smartSavingsMeta", "Same price per unit");
      byId("savingsPill").classList.remove("savings-active");
      return;
    }

    const higher = winner === a ? b : a;
    const difference = higher.perUnit - winner.perUnit;
    const savedPercent = higher.perUnit > 0 ? (difference / higher.perUnit) * 100 : 0;
    const scale = unit === "g" ? 1000 : unit === "ml" ? 1000 : 100;
    const scaleLabel = unit === "g" ? "kg" : unit === "ml" ? "L" : "100 pcs";
    const scaledSaving = difference * scale;
    setText("unitWinner", `${winner.brand} wins at ${formatMoney(winner.perUnit, 4)} per ${unitLabel}.`);
    setText("unitSaving", `${savedPercent.toFixed(1)}% lower per unit · ${formatMoney(scaledSaving)} saved per ${scaleLabel}`);
    setText("smartSavingsValue", `${savedPercent.toFixed(1)}%`);
    setText("smartSavingsMeta", `${formatMoney(scaledSaving)} saved per ${scaleLabel}`);
    byId("savingsPill").classList.add("savings-active");
  }

  // Tool 2: calculate what a free-item or capped-cashback promotion actually costs.
  function calculateOffers() {
    const buy = readNumber("buyX");
    const free = readNumber("getY");
    const price = readNumber("itemPrice");
    const totalItems = buy + free;
    const bill = buy * price;
    setText("bogoDiscount", totalItems > 0 ? `${((free / totalItems) * 100).toFixed(1)}%` : "—");
    setText("bogoUnit", totalItems > 0 ? formatMoney(bill / totalItems) : "—");
    setText("bogoBill", formatMoney(bill));
    setText("bogoCount", String(totalItems));

    const cartBill = readNumber("cartBill");
    const advertisedPct = clamp(readNumber("cashbackPct"), 0, 100);
    const cap = readNumber("cashbackCap");
    const actual = Math.min(cartBill * (advertisedPct / 100), cap);
    const actualPct = cartBill > 0 ? (actual / cartBill) * 100 : null;
    setText("advertisedPct", `${advertisedPct.toFixed(1)}%`);
    setText("actualCashback", formatMoney(actual));
    setText("cashbackDiscount", actualPct === null ? "—" : `${actualPct.toFixed(1)}%`);
    setText("netPayable", formatMoney(Math.max(0, cartBill - actual)));
    setText("cashbackComparison", actualPct === null ? "Add a cart bill to compare" : `${actualPct.toFixed(1)}% actual rate`);
    byId("cashbackVisual").style.width = advertisedPct > 0 && actualPct !== null ? `${clamp((actualPct / advertisedPct) * 100, 0, 100)}%` : "0%";
  }

  // Tool 3: checked tactics update both the tactile cards and six-step risk meter.
  function calculateTrapScore() {
    const checks = [...document.querySelectorAll("[data-trap]")];
    const count = checks.filter((check) => check.checked).length;
    const level = count === 0 ? "low" : count <= 2 ? "medium" : "high";
    setText("trapCount", `${count} / 6`);
    document.querySelectorAll("[data-risk-segment]").forEach((segment, index) => {
      segment.classList.remove("active", "low", "medium", "high");
      if (index < count) segment.classList.add("active", level);
    });
    checks.forEach((check) => {
      const card = check.closest(".trap-card");
      card.classList.toggle("is-checked", check.checked);
      card.classList.toggle("high-risk", check.checked && level === "high");
    });
    const badge = byId("riskBadge");
    badge.className = `risk-badge ${level === "low" ? "" : level}`;
    if (count === 0) {
      setText("riskBadge", "SAFE & TRANSPARENT");
      setText("riskMessage", "No tactics selected. Keep comparing the actual price and product details.");
    } else if (count <= 2) {
      setText("riskBadge", "MODERATE NUDGE · DOUBLE CHECK");
      setText("riskMessage", "A few warning signs are present. Read the terms and compare another seller.");
    } else {
      setText("riskBadge", "HIGH ALERT · 24-HOUR PAUSE");
      setText("riskMessage", "Several pressure tactics are present. Step away and wait 24 hours before deciding.");
    }
    byId("riskProgress").setAttribute("aria-valuenow", String(count));
  }

  // Tool 4: a per-use estimate and compound-growth comparison make opportunity cost tangible.
  function calculateValue() {
    const cost = readNumber("totalCost");
    const uses = readNumber("estimatedUses");
    const perUse = uses > 0 ? cost / uses : null;
    const future = cost * (1.08 ** 5);
    setText("costPerUse", perUse === null ? "Enter uses" : formatMoney(perUse));
    setText("opportunityCost", formatMoney(future));
    setText("spendToday", formatMoney(cost));
    setText("investedValue", formatMoney(future));
    const barMax = Math.max(future, cost, 1);
    byId("spendBar").style.width = `${Math.max(3, (cost / barMax) * 100)}%`;
    byId("investedBar").style.width = `${Math.max(3, (future / barMax) * 100)}%`;
    const isWant = byId("purchaseCategory").value === "want";
    const cooldown = isWant && perUse !== null && perUse > 100;
    byId("cooldownAlert").hidden = !cooldown;
    byId("valueNote").hidden = cooldown;
    if (uses === 0) {
      byId("valueNote").hidden = false;
      setText("valueNote", "Enter at least one realistic use to calculate cost per use.");
    } else if (!cooldown) {
      setText("valueNote", isWant ? "Does your estimate of how often you will use it feel realistic?" : "For an essential purchase, check that this fits your available budget.");
    }
  }

  // Compare packs on a common unit basis and report a positive change as hidden inflation.
  function calculateShrinkflation() {
    const unit = byId("shrinkUnit").value;
    const unitLabel = unit === "pieces" ? "piece" : unit;
    const oldQuantity = readNumber("oldQuantity");
    const newQuantity = readNumber("newQuantity");
    const oldPrice = readNumber("oldPrice");
    const newPrice = readNumber("newPrice");
    const oldUnit = oldQuantity > 0 ? oldPrice / oldQuantity : null;
    const newUnit = newQuantity > 0 ? newPrice / newQuantity : null;
    setText("oldUnitPrice", oldUnit === null ? "Enter quantity" : `${formatMoney(oldUnit, 4)} / ${unitLabel}`);
    setText("newUnitPrice", newUnit === null ? "Enter quantity" : `${formatMoney(newUnit, 4)} / ${unitLabel}`);
    setText("weightLost", oldQuantity > 0 ? `${(((oldQuantity - newQuantity) / oldQuantity) * 100).toFixed(1)}%` : "—");
    setText("hiddenHike", oldUnit !== null && oldUnit > 0 && newUnit !== null ? `${(((newUnit - oldUnit) / oldUnit) * 100).toFixed(1)}%` : "—");
    const alert = byId("shrinkAlert");
    const shrink = oldQuantity > newQuantity && newPrice >= oldPrice && oldUnit !== null && newUnit !== null && newUnit > oldUnit;
    alert.textContent = shrink ? "Stealth inflation alert · less product for the same-or-higher price" : newUnit !== null && oldUnit !== null && newUnit > oldUnit ? "Unit price increased" : "No unit-price increase detected";
    alert.className = `mt-2 text-sm font-extrabold ${shrink || (newUnit !== null && oldUnit !== null && newUnit > oldUnit) ? "text-amber-200" : "text-emerald-200"}`;
  }

  // A transparent annualized estimate converts the added total cost over the EMI term to a yearly rate.
  function calculateEmi() {
    const price = readNumber("emiPrice");
    const months = readNumber("emiMonths");
    const extras = readNumber("processingFee") + readNumber("hiddenCharges") + readNumber("foregoneDiscount");
    const total = price + extras;
    const annualRate = price > 0 && months > 0 ? ((Math.pow(total / price, 12 / months) - 1) * 100) : null;
    setText("emiTrueTotal", formatMoney(total));
    setText("emiExtra", formatMoney(extras));
    setText("emiAnnualRate", annualRate === null || !Number.isFinite(annualRate) ? "Add product price" : `${annualRate.toFixed(1)}%`);
  }

  // Convert any billing cycle to a repeated contribution schedule for the long-term illustration.
  function calculateSubscription() {
    const name = byId("serviceName").value.trim() || "This subscription";
    const fee = readNumber("subscriptionFee");
    const yearlyBilling = byId("billingCycle").value === "yearly";
    const annualCost = fee * (yearlyBilling ? 1 : 12);
    const fiveYearCost = annualCost * 5;
    const periods = yearlyBilling ? 10 : 120;
    const periodicRate = yearlyBilling ? 0.08 : Math.pow(1.08, 1 / 12) - 1;
    const futureValue = periodicRate > 0 ? fee * ((Math.pow(1 + periodicRate, periods) - 1) / periodicRate) : fee * periods;
    setText("subscriptionLabel", `${name} · ${formatMoney(fee)} / ${yearlyBilling ? "year" : "month"}`);
    setText("drainOneYear", formatMoney(annualCost));
    setText("drainFiveYears", formatMoney(fiveYearCost));
    setText("subscriptionWealth", formatMoney(futureValue));
  }

  function renderCartItems() {
    const list = byId("cartItems");
    list.replaceChildren();
    cartItems.forEach((item) => {
      const row = document.createElement("div");
      row.className = "cart-item";
      const details = document.createElement("div");
      details.className = "min-w-0";
      const title = document.createElement("p");
      title.className = "truncate text-xs font-bold text-zinc-100";
      title.textContent = item.name;
      const category = document.createElement("span");
      category.className = `mt-1 inline-block text-[.62rem] font-bold uppercase tracking-wide ${item.type === "need" ? "text-emerald-200" : "text-amber-200"}`;
      category.textContent = item.type;
      details.append(title, category);
      const right = document.createElement("div");
      right.className = "flex shrink-0 items-center gap-2";
      const price = document.createElement("strong");
      price.className = "tabular-nums text-xs text-zinc-200";
      price.textContent = formatMoney(item.price);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "cart-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.name}`);
      remove.dataset.removeCartItem = String(item.id);
      right.append(price, remove);
      row.append(details, right);
      list.append(row);
    });
    byId("cartEmpty").hidden = cartItems.length > 0;
  }

  function calculateCart() {
    const budget = readNumber("targetBudget");
    const total = cartItems.reduce((sum, item) => sum + item.price, 0);
    const needs = cartItems.filter((item) => item.type === "need").reduce((sum, item) => sum + item.price, 0);
    const wants = cartItems.filter((item) => item.type === "want").reduce((sum, item) => sum + item.price, 0);
    const spentPct = budget > 0 ? (total / budget) * 100 : (total > 0 ? 100 : 0);
    const needPct = total > 0 ? (needs / total) * 100 : 0;
    const wantPct = total > 0 ? (wants / total) * 100 : 0;
    const overBudget = total > budget;
    const tooManyWants = wantPct > 30;
    setText("cartTotal", formatMoney(total));
    setText("budgetRemaining", formatMoney(budget - total));
    setText("budgetPercent", `${spentPct.toFixed(1)}%`);
    setText("needsShare", `${needPct.toFixed(1)}%`);
    setText("wantsShare", `${wantPct.toFixed(1)}%`);
    byId("budgetBar").style.width = `${clamp(spentPct, 0, 100)}%`;
    byId("budgetBar").classList.toggle("secondary", overBudget);
    const status = byId("cartStatus");
    status.className = `risk-badge${overBudget ? " high" : tooManyWants ? " medium" : ""}`;
    setText("cartStatus", overBudget ? "OVER BUDGET" : tooManyWants ? "WANTS OVER 30%" : "ON TRACK");
    const warning = byId("cartWarning");
    warning.hidden = !overBudget && !tooManyWants;
    if (overBudget && tooManyWants) setText("cartWarningText", "Over budget and wants exceed 30% of your cart. Pause and remove an item or revisit your target.");
    else if (overBudget) setText("cartWarningText", `Your cart is ${formatMoney(total - budget)} over budget. Review the list before checkout.`);
    else if (tooManyWants) setText("cartWarningText", "Wants are over 30% of your cart. Check which extras matter most before checkout.");
  }

  function loadWatchlist() {
    let saved;
    try {
      saved = window.localStorage.getItem(watchStorageKey);
    } catch (error) {
      console.error("Could not read the local price watchlist:", error);
      watchStorageWarning = "This browser blocked local storage; watchlist changes may not persist.";
      return createDefaultWatchlist();
    }
    if (!saved) return createDefaultWatchlist();
    try {
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new TypeError("Saved watchlist is not a list.");
      const validItems = parsed.filter((item) =>
        item && typeof item.id === "string" && typeof item.name === "string" &&
        Number.isFinite(Number(item.current)) && Number.isFinite(Number(item.target)) &&
        Array.isArray(item.history)
      ).map((item) => ({
        id: item.id,
        name: item.name.slice(0, 80),
        store: typeof item.store === "string" ? item.store.slice(0, 50) : "",
        url: typeof item.url === "string" && /^https?:\/\//i.test(item.url) ? item.url : "",
        current: Math.max(0, Number(item.current)),
        target: Math.max(0, Number(item.target)),
        history: item.history.filter((point) => point && Number.isFinite(Number(point.price)) && typeof point.date === "string")
          .slice(-50).map((point) => ({ date: point.date, price: Math.max(0, Number(point.price)) }))
      }));
      if (validItems.length !== parsed.length) throw new TypeError("Some saved watchlist items are invalid.");
      return validItems;
    } catch (error) {
      console.error("Could not parse the local price watchlist:", error);
      watchStorageWarning = "Saved watchlist data could not be read; the sample list was restored.";
      return createDefaultWatchlist();
    }
  }

  function saveWatchlist() {
    try {
      window.localStorage.setItem(watchStorageKey, JSON.stringify(watchlist));
      return true;
    } catch (error) {
      console.error("Could not save the local price watchlist:", error);
      showToast("Watchlist could not be saved in this browser. Check storage settings.");
      return false;
    }
  }

  function notifyPriceTarget(product) {
    if (product.current > product.target || !("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const notice = new Notification(`${product.name} reached your target`, {
        body: `Recorded price ${formatMoney(product.current)} · target ${formatMoney(product.target)}`
      });
      notice.addEventListener("click", () => window.focus(), { once: true });
    } catch (error) {
      console.error("Could not display a price target notification:", error);
    }
  }

  async function enablePriceNotifications() {
    if (!("Notification" in window)) {
      showToast("This browser does not support desktop notifications.");
      return;
    }
    if (!window.isSecureContext) {
      showToast("Open the hosted app over HTTPS to enable browser notifications.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      showToast(permission === "granted"
        ? "On-device alerts are enabled while the app is open."
        : "Notifications were not enabled. You can still see target alerts in the app.");
    } catch (error) {
      console.error("Could not request notification permission:", error);
      showToast("The browser could not enable notifications. Check its site permissions.");
    }
  }

  function svgNode(name, attributes) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  }

  function renderPriceChart(product) {
    const chart = byId("priceHistoryChart");
    chart.replaceChildren();
    const points = product ? product.history.slice(-20) : [];
    byId("chartEmpty").hidden = points.length > 1;
    const title = svgNode("title", {});
    title.textContent = product ? `Observed price history for ${product.name}` : "No product selected";
    chart.append(title);
    if (points.length < 2) return;

    const width = 640;
    const height = 220;
    const padding = { top: 18, right: 24, bottom: 34, left: 76 };
    const values = points.map((point) => point.price);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const spread = Math.max(maxValue - minValue, Math.max(maxValue * 0.08, 1));
    const low = Math.max(0, minValue - spread * 0.15);
    const high = maxValue + spread * 0.15;
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const xAt = (index) => padding.left + (index / (points.length - 1)) * plotWidth;
    const yAt = (value) => padding.top + ((high - value) / (high - low)) * plotHeight;
    [0, 0.5, 1].forEach((ratio) => {
      const y = padding.top + plotHeight * ratio;
      chart.append(svgNode("line", { x1: padding.left, y1: y, x2: width - padding.right, y2: y, stroke: "rgba(167,243,208,.12)", "stroke-width": 1 }));
      const axis = svgNode("text", { x: padding.left - 10, y: y + 4, fill: "#82968a", "font-size": 11, "text-anchor": "end" });
      axis.textContent = formatMoney(high - (high - low) * ratio, 0);
      chart.append(axis);
    });
    const coordinates = points.map((point, index) => `${xAt(index)},${yAt(point.price)}`).join(" ");
    chart.append(svgNode("polyline", { points: coordinates, fill: "none", stroke: "#34d399", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    points.forEach((point, index) => {
      chart.append(svgNode("circle", { cx: xAt(index), cy: yAt(point.price), r: 4, fill: "#07140d", stroke: "#6ee7b7", "stroke-width": 2 }));
      if (index === 0 || index === points.length - 1) {
        const label = svgNode("text", { x: xAt(index), y: height - 8, fill: "#82968a", "font-size": 11, "text-anchor": index === 0 ? "start" : "end" });
        label.textContent = new Date(point.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
        chart.append(label);
      }
    });
  }

  function renderSelectedWatch() {
    const product = watchlist.find((item) => item.id === selectedWatchId);
    const isSelected = Boolean(product);
    byId("watchSelectedName").textContent = product ? product.name : "No product selected";
    byId("watchSelectedStore").textContent = product ? (product.store || "Store not specified") : "Add a product to start tracking";
    setText("watchLatestPrice", product ? formatMoney(product.current) : "—");
    setText("watchTargetPrice", product ? formatMoney(product.target) : "—");
    const alert = byId("watchAlert");
    alert.className = "risk-badge";
    alert.textContent = !product ? "NO ITEM SELECTED" : product.current <= product.target ? "TARGET REACHED" : "WATCHING PRICE";
    if (product && product.current > product.target) alert.classList.add("medium");
    const link = byId("watchProductLink");
    link.hidden = !product || !product.url;
    if (product && product.url) link.href = product.url;
    byId("recordPriceForm").hidden = !product;
    byId("shareWatchButton").disabled = !product;
    renderPriceChart(product);
  }

  function renderWatchlist() {
    const list = byId("watchlistRows");
    list.replaceChildren();
    if (!watchlist.some((item) => item.id === selectedWatchId)) selectedWatchId = watchlist.length ? watchlist[0].id : null;
    watchlist.forEach((product) => {
      const row = document.createElement("div");
      row.className = "watch-row";
      const select = document.createElement("button");
      select.type = "button";
      select.className = `watch-select${product.id === selectedWatchId ? " selected" : ""}`;
      select.dataset.watchSelect = product.id;
      const name = document.createElement("span");
      name.className = "block truncate text-xs font-extrabold";
      name.textContent = product.name;
      const detail = document.createElement("span");
      detail.className = "mt-1 block text-[.65rem] text-zinc-500";
      detail.textContent = `${product.store || "No store"} · ${formatMoney(product.current)}`;
      select.append(name, detail);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "cart-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${product.name} from watchlist`);
      remove.dataset.removeWatch = product.id;
      row.append(select, remove);
      list.append(row);
    });
    byId("watchCount").textContent = `${watchlist.length} ${watchlist.length === 1 ? "ITEM" : "ITEMS"}`;
    byId("watchEmpty").hidden = watchlist.length > 0;
    renderSelectedWatch();
  }

  function addWatchItem(event) {
    event.preventDefault();
    const name = byId("watchName").value.trim();
    const store = byId("watchStore").value.trim();
    const current = Number(byId("watchCurrent").value);
    const target = Number(byId("watchTarget").value);
    const rawUrl = byId("watchUrl").value.trim();
    let url = "";
    if (rawUrl) {
      try {
        const parsedUrl = new URL(rawUrl);
        if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") throw new Error("Unsupported listing URL scheme.");
        url = parsedUrl.href;
      } catch (error) {
        console.error("Invalid product link:", error);
        showToast("Enter a valid http or https product link, or leave it blank.");
        return;
      }
    }
    if (!name || !Number.isFinite(current) || current <= 0 || !Number.isFinite(target) || target <= 0) {
      showToast("Enter a product name, current price and target price greater than ₹0.");
      return;
    }
    const id = `watch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    watchlist.push({ id, name, store, url, current, target, history: [{ date: new Date().toISOString(), price: current }] });
    selectedWatchId = id;
    saveWatchlist();
    renderWatchlist();
    byId("watchForm").reset();
    recalculateAll();
    if (current <= target) {
      showToast(`${name} is already at or below your target price.`);
      notifyPriceTarget({ name, current, target });
    }
  }

  function recordWatchedPrice(event) {
    event.preventDefault();
    const product = watchlist.find((item) => item.id === selectedWatchId);
    const price = Number(byId("recordedPrice").value);
    if (!product || !Number.isFinite(price) || price <= 0) {
      showToast("Select a product and enter a price greater than ₹0.");
      return;
    }
    product.current = price;
    product.history.push({ date: new Date().toISOString(), price });
    product.history = product.history.slice(-50);
    saveWatchlist();
    renderWatchlist();
    byId("recordPriceForm").reset();
    recalculateAll();
    if (price <= product.target) {
      showToast(`${product.name} reached your target price.`);
      notifyPriceTarget(product);
    }
  }

  function acceptSharedListing() {
    const params = new URLSearchParams(window.location.search);
    const sharedTitle = params.get("title") || "";
    const sharedText = params.get("text") || "";
    const sharedUrl = params.get("url") || "";
    if (!sharedTitle && !sharedText && !sharedUrl) return;
    const extractedUrl = sharedUrl || (sharedText.match(/https?:\/\/\S+/i) || [""])[0];
    const title = sharedTitle || sharedText.replace(extractedUrl, "").trim();
    if (title) byId("watchName").value = title.slice(0, 80);
    if (extractedUrl) byId("watchUrl").value = extractedUrl;
    showToast("Shared listing details are ready. Add a current price and target to save it.");
  }

  function calculateMarketplace() {
    const stores = ["A", "B", "C"].map((suffix) => {
      const base = readNumber(`storePrice${suffix}`) + readNumber(`storeMarkup${suffix}`);
      const taxRate = clamp(readNumber(`storeGst${suffix}`), 0, 100);
      const total = base * (1 + taxRate / 100) + readNumber(`storeDelivery${suffix}`);
      const name = byId(`storeName${suffix}`).value.trim() || `Option ${suffix}`;
      setText(`landedCost${suffix}`, formatMoney(total));
      return { name, total };
    });
    const sorted = [...stores].sort((a, b) => a.total - b.total);
    const saving = Math.max(0, sorted[sorted.length - 1].total - sorted[0].total);
    marketplacePotentialSavings = saving;
    setText("landedWinner", `${sorted[0].name} has the lowest estimated checkout total at ${formatMoney(sorted[0].total)}.`);
    setText("landedSaving", `Comparing the same item, the lowest is ${formatMoney(saving)} below the highest option in ${byId("deliveryRegion").value.trim() || "your delivery zone"}.`);

    const cart = readNumber("rewardCart");
    const rewardPct = clamp(readNumber("cardRewardPct"), 0, 100);
    const rewardCap = readNumber("cardRewardCap");
    const canStack = byId("allowRewardStack").checked;
    const offers = ["A", "B"].map((suffix) => {
      const minSpend = readNumber(`couponMin${suffix}`);
      const pct = clamp(readNumber(`couponPct${suffix}`), 0, 100);
      const cap = readNumber(`couponCap${suffix}`);
      const eligible = cart > 0 && cart >= minSpend && pct > 0;
      const discount = eligible ? Math.min(cart * pct / 100, cap, cart) : 0;
      const reward = canStack ? Math.min((cart - discount) * rewardPct / 100, rewardCap) : 0;
      return { code: byId(`couponCode${suffix}`).value.trim() || `Offer ${suffix}`, discount, reward, total: discount + reward, eligible };
    }).sort((a, b) => b.total - a.total);
    const best = offers[0];
    const totalSavings = Math.min(cart, best.total);
    couponPotentialSavings = totalSavings;
    setText("bestCoupon", best.eligible ? best.code : "No eligible code");
    setText("optimizedSavings", formatMoney(totalSavings));
    setText("optimizedPay", formatMoney(Math.max(0, cart - totalSavings)));
    setText("couponNote", best.eligible
      ? `${best.code}: ${formatMoney(best.discount)} coupon + ${formatMoney(best.reward)} rewards${canStack ? " (assuming stacking is allowed)" : " (rewards not stacked)"}; verify terms at checkout.`
      : "Neither entered coupon meets its minimum spend or has a discount. Review terms and verify rewards at checkout.");
  }

  function calculateQuoteAudit() {
    const lines = byId("quoteText").value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const parsed = [];
    const unparsed = [];
    lines.forEach((line) => {
      const currencyMatch = line.match(/^(.*?)\s*(?:₹|INR)\s*([\d,]+(?:\.\d{1,2})?)\s*$/i);
      const plainMatch = line.match(/^(.*?)\s+([\d,]+(?:\.\d{1,2})?)\s*$/);
      const match = currencyMatch || plainMatch;
      const name = match ? (currencyMatch ? currencyMatch[1] : plainMatch[1]).replace(/[-:]\s*$/, "").trim() : "";
      const amountText = match ? (currencyMatch ? currencyMatch[2] : plainMatch[2]) : "";
      const amount = Number(amountText.replace(/,/g, ""));
      if (!name || !Number.isFinite(amount)) {
        unparsed.push(line);
        return;
      }
      parsed.push({ name, amount, key: name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() });
    });
    setText("quoteLineCount", String(parsed.length));
    setText("quoteTotal", formatMoney(parsed.reduce((sum, item) => sum + item.amount, 0)));
    const flags = byId("quoteFlags");
    flags.replaceChildren();
    let flagged = 0;
    const counts = new Map();
    parsed.forEach((item) => counts.set(item.key, (counts.get(item.key) || 0) + 1));
    counts.forEach((count, key) => {
      if (count < 2) return;
      flagged++;
      const duplicateCost = parsed.filter((item) => item.key === key).slice(1).reduce((sum, item) => sum + item.amount, 0);
      appendAuditFlag(flags, `Possible repeated line “${key}” appears ${count} times (${formatMoney(duplicateCost)} repeated after the first). Check whether both charges are valid.`, "medium");
    });
    const addOns = parsed.filter((item) => /warranty|protection|insurance|installation|accessory|membership|subscription/i.test(item.name));
    if (addOns.length) {
      flagged++;
      appendAuditFlag(flags, `Review ${addOns.map((item) => item.name).join(", ")}: these may be optional add-ons.`, "medium");
    }
    if (unparsed.length) appendAuditFlag(flags, `${unparsed.length} line(s) could not be read as “description + amount”: ${unparsed.slice(0, 2).join("; ")}`, "low");
    if (!flagged && !unparsed.length) appendAuditFlag(flags, "No obvious repeated line or keyword-based add-on found. Still compare each charge with the seller’s terms.", "low");
  }

  function appendAuditFlag(container, message, level) {
    const item = document.createElement("p");
    item.className = `audit-flag ${level}`;
    item.textContent = message;
    container.append(item);
  }

  function calculateOwnershipCost() {
    const years = clamp(Math.floor(readNumber("tcoYears")), 1, 30);
    const periodic = readNumber("tcoMaintenance") + readNumber("tcoConsumables") + readNumber("tcoSubscription") * 12;
    const total = readNumber("tcoPurchase") + readNumber("tcoWarranty") + periodic * years - readNumber("tcoResale");
    setText("tcoTotal", formatMoney(total));
    setText("tcoMonthly", formatMoney(total / (years * 12)));
  }

  function calculateDealScore() {
    const current = readNumber("dealCurrent");
    const low = readNumber("dealLow");
    const average = readNumber("dealAverage");
    const high = readNumber("dealHigh");
    const trust = clamp(readNumber("sellerTrust"), 1, 5);
    if (high <= low) {
      setText("dealScoreValue", "Add a valid price range");
      setText("dealAdvice", "The observed high must be greater than the observed low to calculate a score.");
      setText("dealScoreBadge", "NEED A VALID RANGE");
      byId("dealScoreBar").style.width = "0%";
      return;
    }
    const priceScore = clamp((high - current) / (high - low), 0, 1) * 100;
    const score = Math.round(priceScore * 0.8 + (trust / 5) * 20);
    const flexible = byId("dealUrgency").value === "flexible";
    const saleSoon = readNumber("saleDays") <= 30;
    const advice = current <= low * 1.05
      ? "Near the lowest price you entered. If the seller and product check out, this may be a reasonable time to buy."
      : current > average && flexible && saleSoon
        ? "Above the usual price you entered, and you can wait for a sale you expect. Waiting is an option, but future prices are uncertain."
        : current <= average
          ? "At or below your entered usual price. Compare condition, delivery and seller reliability before deciding."
          : flexible
            ? "Above your entered usual price. If the purchase is not urgent, compare another seller or wait and track prices."
            : "You marked this as needed soon. Check the seller and total cost, then decide whether the current price fits your budget.";
    setText("dealScoreValue", `${score} / 100`);
    setText("dealAdvice", advice);
    setText("dealScoreBadge", score >= 75 ? "STRONG VALUE SIGNAL" : score >= 45 ? "COMPARE BEFORE BUYING" : "PRICE LOOKS HIGH");
    byId("dealScoreBar").style.width = `${score}%`;
  }

  function calculateSpecMatrix() {
    const nameA = byId("specNameA").value.trim() || "Option A";
    const nameB = byId("specNameB").value.trim() || "Option B";
    setText("specHeadA", `${nameA} · score 1–5`);
    setText("specHeadB", `${nameB} · score 1–5`);
    let weightTotal = 0;
    let scoreA = 0;
    let scoreB = 0;
    [1, 2, 3].forEach((index) => {
      const weight = clamp(readNumber(`specWeight${index}`), 1, 5);
      weightTotal += weight;
      scoreA += clamp(readNumber(`specScoreA${index}`), 1, 5) * weight;
      scoreB += clamp(readNumber(`specScoreB${index}`), 1, 5) * weight;
    });
    setText("specResultA", `${nameA} weighted score: ${((scoreA / (weightTotal * 5)) * 100).toFixed(0)}%`);
    setText("specResultB", `${nameB} weighted score: ${((scoreB / (weightTotal * 5)) * 100).toFixed(0)}%`);
  }

  function buildNegotiationDraft() {
    const item = byId("negItem").value.trim() || "this item";
    const sellerType = byId("negSeller").value;
    const ask = readNumber("negAsk");
    const market = readNumber("negMarket");
    const offer = readNumber("negOffer");
    const seller = sellerType === "local" ? "Hi, I’m interested in" : sellerType === "private" ? "Hello, I’m interested in" : "Hello, I’m considering";
    const detail = sellerType === "private"
      ? `I’ve seen similar items around ${formatMoney(market)}. Would you consider ${formatMoney(offer)}, subject to checking the item’s condition?`
      : `I’ve compared similar offers around ${formatMoney(market)}. Would you be able to offer ${formatMoney(offer)}?`;
    const close = ask > 0 && offer >= ask ? "I’m happy to discuss a fair price." : "I understand if that isn’t possible—thank you for considering it.";
    byId("negotiationDraft").value = `${seller} ${item}. ${detail} ${close}`;
  }

  function renderAiMessages() {
    const log = byId("aiChatLog");
    log.replaceChildren();
    const messages = aiChatMessages.length
      ? aiChatMessages
      : [{ role: "assistant", content: "Hi! I can help compare a deal, understand fees, or plan questions to ask a seller. I cannot verify live prices or coupon codes." }];
    messages.forEach((message) => {
      const bubble = document.createElement("p");
      bubble.className = `chat-bubble ${message.role === "user" ? "user" : "assistant"}`;
      bubble.textContent = message.content;
      log.append(bubble);
    });
  }

  function setAiStatus(id, message, isError = false) {
    const status = byId(id);
    status.textContent = message;
    status.classList.toggle("text-rose-200", isError);
    status.classList.toggle("text-zinc-500", !isError);
  }

  async function requestAi(payload) {
    let response;
    try {
      response = await fetch("/api/deal-assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
    } catch (error) {
      console.error("Could not reach the Smart Buyer AI function:", error);
      throw new Error("AI is unavailable here. Deploy the app with its Netlify function and configure the service first.");
    }
    let result;
    try {
      result = await response.json();
    } catch (error) {
      console.error("Could not read the Smart Buyer AI response:", error);
      if (!response.ok) throw new Error(`The AI endpoint returned HTTP ${response.status}. Confirm the app is deployed on its configured Netlify site.`);
      throw new Error("The AI service returned an unreadable response. Please retry.");
    }
    if (!response.ok) throw new Error(result.error || `The AI request failed (${response.status}).`);
    if (typeof result.reply !== "string" || !result.reply.trim()) throw new Error("The AI service returned an empty answer. Please retry.");
    return result.reply.trim();
  }

  async function sendAiMessage(event) {
    event.preventDefault();
    const input = byId("aiMessage");
    const text = input.value.trim();
    if (!text) {
      setAiStatus("aiChatStatus", "Type a question first.", true);
      return;
    }
    if (text.length > 2000) {
      setAiStatus("aiChatStatus", "Keep each message under 2,000 characters.", true);
      return;
    }
    const button = byId("aiSendButton");
    const generation = aiChatGeneration;
    button.disabled = true;
    aiChatMessages.push({ role: "user", content: text });
    renderAiMessages();
    input.value = "";
    setAiStatus("aiChatStatus", "Thinking…");
    try {
      const reply = await requestAi({ mode: "chat", messages: aiChatMessages.slice(-12) });
      if (generation !== aiChatGeneration) return;
      aiChatMessages.push({ role: "assistant", content: reply });
      aiChatMessages = aiChatMessages.slice(-12);
      renderAiMessages();
      setAiStatus("aiChatStatus", "Answer generated. Verify prices and terms with the seller.");
    } catch (error) {
      if (generation !== aiChatGeneration) return;
      console.error("Smart Buyer chat request failed:", error);
      aiChatMessages.pop();
      renderAiMessages();
      input.value = text;
      setAiStatus("aiChatStatus", error.message, true);
    } finally {
      button.disabled = false;
      input.focus();
    }
  }

  function readImageAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file.type || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        reject(new Error("Choose a PNG, JPEG, or WebP image."));
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        reject(new Error("Choose an image smaller than 2 MB."));
        return;
      }
      const reader = new FileReader();
      reader.addEventListener("load", () => {
        if (typeof reader.result !== "string") {
          reject(new Error("The selected image could not be read."));
          return;
        }
        resolve(reader.result);
      }, { once: true });
      reader.addEventListener("error", () => reject(reader.error || new Error("The selected image could not be read.")), { once: true });
      reader.readAsDataURL(file);
    });
  }

  async function auditQuoteWithAi() {
    const quoteText = byId("aiQuoteText").value.trim();
    const file = byId("quoteImage").files[0];
    if (!quoteText && !file) {
      setAiStatus("aiQuoteStatus", "Paste quote lines or choose an image first.", true);
      return;
    }
    const button = byId("aiQuoteButton");
    const generation = aiQuoteGeneration;
    button.disabled = true;
    button.textContent = "Reviewing…";
    setAiStatus("aiQuoteStatus", "Reading the supplied quote…");
    try {
      const imageDataUrl = file ? await readImageAsDataUrl(file) : "";
      const reply = await requestAi({ mode: "quote-audit", quoteText, imageDataUrl });
      if (generation !== aiQuoteGeneration) return;
      byId("aiQuoteResult").textContent = reply;
      setAiStatus("aiQuoteStatus", "AI review complete. Check every amount and flag against the original.");
    } catch (error) {
      if (generation !== aiQuoteGeneration) return;
      console.error("AI quote review failed:", error);
      setAiStatus("aiQuoteStatus", error.message, true);
    } finally {
      button.disabled = false;
      button.textContent = "Analyze quote with AI";
    }
  }

  async function draftNegotiationWithAi() {
    const button = byId("aiNegotiationButton");
    const generation = aiNegotiationGeneration;
    button.disabled = true;
    button.textContent = "Drafting…";
    setAiStatus("aiNegotiationStatus", "Preparing a respectful draft…");
    try {
      const reply = await requestAi({
        mode: "negotiation",
        item: byId("aiNegotiationItem").value,
        seller: byId("aiNegotiationSeller").selectedOptions[0].textContent,
        askingPrice: readNumber("aiNegotiationAsk"),
        comparablePrice: readNumber("aiNegotiationMarket"),
        offer: readNumber("aiNegotiationOffer")
      });
      if (generation !== aiNegotiationGeneration) return;
      byId("aiNegotiationDraft").value = reply;
      setAiStatus("aiNegotiationStatus", "Draft ready. Edit it and verify any claim before sending.");
    } catch (error) {
      if (generation !== aiNegotiationGeneration) return;
      console.error("AI negotiation draft failed:", error);
      setAiStatus("aiNegotiationStatus", error.message, true);
    } finally {
      button.disabled = false;
      button.textContent = "Draft with AI";
    }
  }

  function calculateNewTools() {
    calculateMarketplace();
    calculateQuoteAudit();
    calculateOwnershipCost();
    calculateDealScore();
    calculateSpecMatrix();
  }

  function addCartItem(event) {
    event.preventDefault();
    const name = byId("cartItemName").value.trim();
    const price = Number(byId("cartItemPrice").value);
    if (!name || !Number.isFinite(price) || price <= 0) {
      showToast("Enter an item name and a price greater than ₹0.");
      return;
    }
    cartItems.push({ id: nextCartItemId++, name, price, type: byId("cartItemType").value });
    byId("cartForm").reset();
    renderCartItems();
    recalculateAll();
  }

  function updateSavingsPill() {
    const [a, b] = getProducts();
    let total = 0;
    if (a.perUnit !== null && b.perUnit !== null) total += Math.abs(a.perUnit - b.perUnit) * Math.min(a.quantity, b.quantity);
    const buy = readNumber("buyX");
    const free = readNumber("getY");
    const itemPrice = readNumber("itemPrice");
    if (buy + free > 0) total += itemPrice * free;
    const bill = readNumber("cartBill");
    if (bill > 0) total += Math.min(bill * clamp(readNumber("cashbackPct"), 0, 100) / 100, readNumber("cashbackCap"));
    const oldQty = readNumber("oldQuantity");
    const newQty = readNumber("newQuantity");
    const oldPrice = readNumber("oldPrice");
    const newPrice = readNumber("newPrice");
    if (oldQty > 0 && newQty > 0) total += Math.max(0, (newPrice / newQty - oldPrice / oldQty) * newQty);
    total += marketplacePotentialSavings + couponPotentialSavings;
    setText("smartSavingsValue", formatMoney(total));
    setText("smartSavingsMeta", "Potential savings across your comparisons");
    byId("savingsPill").classList.toggle("savings-active", total > 0);
  }

  // Every tool is recalculated from one guarded event boundary so input mistakes stay recoverable.
  function recalculateAll() {
    try {
      calculateUnitPrices();
      calculateOffers();
      calculateTrapScore();
      calculateValue();
      calculateShrinkflation();
      calculateEmi();
      calculateSubscription();
      calculateCart();
      calculateNewTools();
      updateSavingsPill();
    } catch (error) {
      console.error("Smart Buyer calculation error:", error);
      showToast("A calculation could not be updated. Check the entered values and try again.");
    }
  }

  function activateTab(name, focus = false) {
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
  }

  const presets = {
    rice: { unit: "g", A: ["Grain House", 365, 5, 0, 5000], B: ["Value Basket", 299, 0, 0, 4000] },
    snacks: { unit: "g", A: ["Crunch Club", 30, 0, 0, 60], B: ["Snack Stop", 28, 0, 0, 45] },
    local: { unit: "pieces", A: ["CloudMart", 159, 10, 39, 1], B: ["Corner Store", 180, 0, 0, 1] }
  };

  function applyPreset(name) {
    const preset = presets[name];
    if (!preset) return;
    byId("measurementUnit").value = preset.unit;
    ["A", "B"].forEach((suffix) => {
      const [brand, price, discount, fee, quantity] = preset[suffix];
      byId(`brand${suffix}`).value = brand;
      byId(`price${suffix}`).value = price;
      byId(`discount${suffix}`).value = discount;
      byId(`fee${suffix}`).value = fee;
      byId(`quantity${suffix}`).value = quantity;
    });
    document.querySelectorAll("[data-preset]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.preset === name)));
    recalculateAll();
  }

  function resetApp() {
    document.querySelectorAll("input").forEach((input) => {
      if (input.type === "checkbox" || input.type === "radio") input.checked = input.defaultChecked;
      else input.value = input.defaultValue;
    });
    document.querySelectorAll("textarea").forEach((textarea) => { textarea.value = textarea.defaultValue; });
    document.querySelectorAll("select").forEach((select) => {
      const selectedDefault = [...select.options].find((option) => option.defaultSelected);
      select.value = selectedDefault ? selectedDefault.value : select.options[0].value;
    });
    document.querySelectorAll("[data-preset]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.preset === "rice")));
    document.querySelectorAll("[data-category]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.category === "want")));
    byId("estimatedUses").value = "20";
    cartItems = defaultCartItems.map((item) => ({ ...item }));
    nextCartItemId = 4;
    watchlist = createDefaultWatchlist();
    selectedWatchId = watchlist[0].id;
    aiChatGeneration += 1;
    aiQuoteGeneration += 1;
    aiNegotiationGeneration += 1;
    aiChatMessages = [];
    renderAiMessages();
    byId("aiQuoteResult").textContent = "";
    setAiStatus("aiChatStatus", "Your chat stays on this page and is not saved.");
    setAiStatus("aiQuoteStatus", "No quote sent yet.");
    setAiStatus("aiNegotiationStatus", "No AI draft generated yet.");
    saveWatchlist();
    renderCartItems();
    renderWatchlist();
    activateTab("unit");
    recalculateAll();
    showToast("All tools are reset to their shopping examples.");
  }

  function shareSummary() {
    const report = [
      "Smart Buyer: Best Deal Finder",
      `Unit Price: ${byId("unitWinner").textContent}`,
      `Offer Decoder: ${byId("actualCashback").textContent} cashback at ${byId("cashbackDiscount").textContent} actual rate`,
      `Marketing Trap Score: ${byId("trapCount").textContent} tactics`,
      `Need / Want: ${byId("costPerUse").textContent} per use; 5-year value ${byId("opportunityCost").textContent}`,
      `Shrinkflation: ${byId("hiddenHike").textContent} hidden unit-price change`,
      `EMI: ${byId("emiTrueTotal").textContent} total; ${byId("emiAnnualRate").textContent} estimated annual cost rate`,
      `Subscription: ${byId("drainOneYear").textContent} one-year drain; ${byId("subscriptionWealth").textContent} illustrative 10-year invested value`,
      `Smart Cart: ${byId("cartTotal").textContent} of ${formatMoney(readNumber("targetBudget"))} budget; wants are ${byId("wantsShare").textContent}`,
      `Marketplace: ${byId("landedWinner").textContent}`,
      `Coupon optimizer: ${byId("bestCoupon").textContent}; estimated savings ${byId("optimizedSavings").textContent}`,
      `Quote audit total: ${byId("quoteTotal").textContent}`,
      `Ownership cost: ${byId("tcoTotal").textContent}`,
      `Deal score: ${byId("dealScoreValue").textContent}`,
      `Price watchlist: ${watchlist.length} item(s) saved in this browser`
    ].join("\n");
    copyText(report, "Summary copied. Paste it into your project notes or message.", "This browser blocked clipboard access. Try Share summary in a browser that allows copying.");
  }

  function copyText(text, successMessage, errorMessage) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (error) { console.error("Could not copy text:", error); }
    textarea.remove();
    showToast(copied ? successMessage : errorMessage);
  }

  async function shareWatchedProduct() {
    const product = watchlist.find((item) => item.id === selectedWatchId);
    if (!product) return;
    const details = `${product.name}: latest observed ${formatMoney(product.current)}, target ${formatMoney(product.target)}${product.store ? ` at ${product.store}` : ""}.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: product.name, text: details, url: product.url || window.location.href });
        showToast("Product details shared.");
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
        console.error("Native product sharing failed:", error);
      }
    }
    copyText(`${details}${product.url ? ` ${product.url}` : ""}`, "Product details copied.", "This browser blocked copying. Select and copy the product details manually.");
  }

  function makeManifestUrl() {
    const iconSvg = "<svg xmlns='http://www.w3.org/2000/svg' width='512' height='512' viewBox='0 0 192 192'><rect width='192' height='192' rx='38' fill='#07140d'/><path d='M28 34h17l19 91a12 12 0 0 0 12 10h65a12 12 0 0 0 12-9l16-62H58' fill='none' stroke='#34d399' stroke-width='11' stroke-linecap='round' stroke-linejoin='round'/><circle cx='83' cy='158' r='10' fill='#34d399'/><circle cx='142' cy='158' r='10' fill='#34d399'/></svg>";
    const icon = `data:image/svg+xml,${encodeURIComponent(iconSvg)}`;
    const appUrl = new URL(window.location.href);
    appUrl.search = "";
    appUrl.hash = "";
    const manifest = { name: "Smart Buyer: Best Deal Finder", short_name: "Smart Buyer", description: "A Grade 8 financial literacy toolkit for smarter shopping decisions.", start_url: appUrl.href, scope: new URL(".", appUrl).href, display: "standalone", background_color: "#050806", theme_color: "#050806", icons: [{ src: icon, sizes: "any", type: "image/svg+xml", purpose: "any" }], share_target: { action: appUrl.href, method: "GET", params: { title: "title", text: "text", url: "url" } } };
    return `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`;
  }

  // The downloaded app is self-contained too; no sibling CSS or script files are needed.
  function downloadStandaloneFile() {
    try {
      const standalone = document.documentElement.cloneNode(true);
      const standaloneManifest = standalone.querySelector('link[rel="manifest"]');
      if (standaloneManifest) standaloneManifest.setAttribute("href", makeManifestUrl());
      const blob = new Blob(["<!doctype html>\n", standalone.outerHTML], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Smart-Buyer-Deal-Finder-App.html";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      showToast("App file downloaded. Open it on your device, then choose Add to Home Screen or Install App in the browser menu.");
    } catch (error) {
      console.error("Standalone download failed:", error);
      showToast("For the standalone download, open this app from its HTTPS website and try again. On a hosted app, use Add to Home Screen in your browser.");
    }
  }

  function installOrDownload() {
    if (!deferredInstallPrompt) {
      downloadStandaloneFile();
      return;
    }
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then((choice) => {
      showToast(choice.outcome === "accepted" ? "Smart Buyer was added to your apps." : "Install dismissed. You can try again from this button.");
    }).catch(() => downloadStandaloneFile()).finally(() => { deferredInstallPrompt = null; });
  }

  function bindEvents() {
    document.addEventListener("input", recalculateAll);
    document.addEventListener("change", recalculateAll);
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      tab.addEventListener("click", () => activateTab(tab.dataset.tab));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const tabs = [...document.querySelectorAll("[data-tab]")];
        const nextIndex = (tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        activateTab(tabs[nextIndex].dataset.tab, true);
      });
    });
    document.querySelectorAll("[data-preset]").forEach((button) => button.addEventListener("click", () => applyPreset(button.dataset.preset)));
    document.querySelectorAll("[data-category]").forEach((button) => {
      button.addEventListener("click", () => {
        const category = button.dataset.category;
        byId("purchaseCategory").value = category;
        document.querySelectorAll("[data-category]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
        recalculateAll();
      });
    });
    document.querySelectorAll("[data-uses]").forEach((button) => button.addEventListener("click", () => {
      byId("estimatedUses").value = button.dataset.uses;
      recalculateAll();
    }));
    document.querySelectorAll("[data-subscription]").forEach((button) => button.addEventListener("click", () => {
      const examples = {
        gaming: ["Gaming Pass", 149],
        media: ["Music / Video App", 199],
        cloud: ["Cloud / App Trial", 299]
      };
      const selection = examples[button.dataset.subscription];
      if (!selection) return;
      byId("serviceName").value = selection[0];
      byId("subscriptionFee").value = String(selection[1]);
      byId("billingCycle").value = "monthly";
      recalculateAll();
    }));
    byId("cartForm").addEventListener("submit", addCartItem);
    byId("cartItems").addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-cart-item]");
      if (!button) return;
      const id = Number(button.dataset.removeCartItem);
      cartItems = cartItems.filter((item) => item.id !== id);
      renderCartItems();
      recalculateAll();
    });
    byId("watchForm").addEventListener("submit", addWatchItem);
    byId("recordPriceForm").addEventListener("submit", recordWatchedPrice);
    byId("enablePriceNotifications").addEventListener("click", enablePriceNotifications);
    byId("watchlistRows").addEventListener("click", (event) => {
      const removeButton = event.target.closest("[data-remove-watch]");
      if (removeButton) {
        const id = removeButton.dataset.removeWatch;
        watchlist = watchlist.filter((item) => item.id !== id);
        if (selectedWatchId === id) selectedWatchId = watchlist.length ? watchlist[0].id : null;
        saveWatchlist();
        renderWatchlist();
        recalculateAll();
        return;
      }
      const selectButton = event.target.closest("[data-watch-select]");
      if (selectButton) {
        selectedWatchId = selectButton.dataset.watchSelect;
        renderWatchlist();
      }
    });
    byId("shareWatchButton").addEventListener("click", shareWatchedProduct);
    byId("auditQuoteButton").addEventListener("click", recalculateAll);
    byId("aiChatForm").addEventListener("submit", sendAiMessage);
    byId("aiQuoteButton").addEventListener("click", auditQuoteWithAi);
    byId("aiNegotiationButton").addEventListener("click", draftNegotiationWithAi);
    byId("aiClearButton").addEventListener("click", () => {
      aiChatGeneration += 1;
      aiChatMessages = [];
      renderAiMessages();
      setAiStatus("aiChatStatus", "Chat cleared. This conversation is not saved.");
    });
    document.querySelectorAll("[data-ai-prompt]").forEach((button) => {
      button.addEventListener("click", () => {
        byId("aiMessage").value = button.dataset.aiPrompt;
        byId("aiMessage").focus();
      });
    });
    byId("buildNegotiation").addEventListener("click", () => {
      try {
        buildNegotiationDraft();
      } catch (error) {
        console.error("Could not draft a negotiation message:", error);
        showToast("The message could not be drafted. Check the item and price inputs.");
      }
    });
    byId("resetButton").addEventListener("click", resetApp);
    byId("shareButton").addEventListener("click", shareSummary);
    byId("installButton").addEventListener("click", installOrDownload);
    byId("toastClose").addEventListener("click", hideToast);
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
    });
    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      showToast("Smart Buyer was installed successfully.");
    });
  }

  function initialize() {
    watchlist = loadWatchlist();
    selectedWatchId = watchlist.length ? watchlist[0].id : null;
    bindEvents();
    renderAiMessages();
    const manifestLink = document.querySelector('link[rel="manifest"]') || document.createElement("link");
    manifestLink.rel = "manifest";
    manifestLink.href = makeManifestUrl();
    if (!manifestLink.parentNode) document.head.append(manifestLink);
    renderCartItems();
    renderWatchlist();
    recalculateAll();
    acceptSharedListing();
    if (watchStorageWarning) showToast(watchStorageWarning);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
  window.addEventListener("load", recalculateAll, { once: true });
})();