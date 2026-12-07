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
  const progressStorageKey = "smartBuyerLearningProgress";
  const toolDefinitions = [
    { key: "unit", title: "True unit price", question: "Which option is the better value per unit, and what details helped you decide?", results: [["unitWinner", "Comparison"], ["unitSaving", "Difference"], ["unitA", "Option A unit price"], ["unitB", "Option B unit price"]] },
    { key: "offers", title: "Offer decoder", question: "Does the offer save money only if you buy more than you need? Explain using the totals.", results: [["bogoDiscount", "Bundle discount"], ["bogoUnit", "Price per item"], ["bogoBill", "Bundle bill"], ["actualCashback", "Cashback"], ["cashbackDiscount", "Actual cashback rate"], ["netPayable", "Amount payable"]] },
    { key: "traps", title: "Marketing trick scanner", question: "Which tactic would make you pause and check the offer more carefully?", results: [["trapCount", "Tactics selected"], ["riskBadge", "Risk level"], ["riskMessage", "What to consider"]] },
    { key: "value", title: "Need vs. want value check", question: "Would this purchase feel worthwhile at the cost per use shown? Why or why not?", results: [["costPerUse", "Cost per use"], ["opportunityCost", "Five-year illustration"]] },
    { key: "shrink", title: "Shrinkflation detector", question: "How might a smaller package hide a price increase from a shopper?", results: [["shrinkAlert", "Comparison"], ["oldUnitPrice", "Old unit price"], ["newUnitPrice", "New unit price"], ["weightLost", "Quantity change"], ["hiddenHike", "Unit-price change"]] },
    { key: "emi", title: "No-cost EMI & BNPL decoder", question: "Is 'no-cost' EMI really free? What would you check before agreeing?", results: [["emiTrueTotal", "True total cost"], ["emiExtra", "Extra cost vs cash"], ["emiAnnualRate", "Estimated annual cost rate"]] },
    { key: "subscriptions", title: "Subscription & auto-renewal drain", question: "Which renewal date or reminder would help you avoid paying for a service you no longer use?", results: [["subscriptionLabel", "Subscription"], ["drainOneYear", "One-year cost"], ["drainFiveYears", "Five-year cost"], ["subscriptionWealth", "Illustrative invested value"]] },
    { key: "cart", title: "Smart cart & impulse budget guard", question: "If your cart is over budget, which item could you remove first, and why?", results: [["cartStatus", "Budget status"], ["cartTotal", "Cart total"], ["budgetRemaining", "Budget remaining"], ["needsShare", "Needs share"], ["wantsShare", "Wants share"]] },
    { key: "life", title: "Work-time cost converter", question: "Would you trade the work time shown for this item? What makes it worth it or not?", results: [["lifeProduct", "Item"], ["lifeHourly", "Hourly value"], ["lifeNeeded", "Work time"], ["lifeDays", "Workdays"]] },
    { key: "cpu", title: "Value estimator", question: "How often will you realistically use the item, and how does that change its cost per use?", results: [["cpuPerUse", "Cost per use"], ["cpuFuture", "Five-year illustration"], ["cpuVerdict", "Value check"]] },
    { key: "bundle", title: "Bundle vs. single", question: "Would you buy the extra items without the deal? Compare the bundle outflow with what you need.", results: [["bundleSingleUnit", "Single unit"], ["bundleUnit", "Bundle unit"], ["bundleNeedCash", "Cost for needed items"], ["bundleCash", "Bundle outflow"], ["bundleVerdict", "Result"]] },
    { key: "split", title: "Fair bank-offer split", question: "Does sharing the offer make the deal fair for both shoppers? Use the amounts to explain.", results: [["splitStatus", "Offer status"], ["splitYourShare", "Your discount share"], ["splitFriendShare", "Friend's discount share"], ["splitYouPay", "Your payment"], ["splitFriendPay", "Friend's payment"]] },
    { key: "repair", title: "Repair vs. replace advisor", question: "What else would you check—such as safety, warranty or likely future repairs—before choosing?", results: [["repairRatio", "Repair cost vs replacement"], ["repairRemaining", "Estimated life remaining"], ["repairVerdict", "Result"]] }
  ];
  let savedProgress = { version: 1, tools: {} };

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
    total += readNumber("splitDiscount");
    if (byId("repairVerdict")?.textContent.startsWith("REPAIR IT")) total += readNumber("repairNew") - readNumber("repairCost");
    setText("smartSavingsValue", formatMoney(total));
    setText("smartSavingsMeta", "Potential savings across your comparisons");
    byId("savingsPill").classList.toggle("savings-active", total > 0);
  }

  function calculateSuiteTools() {
    try {
      const lifePrice = readNumber("lifePrice");
      const lifeIncome = readNumber("lifeIncome");
      const lifeHours = readNumber("lifeHours");
      const hourly = lifeHours > 0 ? lifeIncome / lifeHours : 0;
      const lifeNeeded = hourly > 0 ? lifePrice / hourly : 0;
      const hours = Math.floor(lifeNeeded);
      const minutes = Math.round((lifeNeeded - hours) * 60);
      setText("lifeHourly", formatMoney(hourly));
      setText("lifeNeeded", `${hours}h ${minutes}m`);
      setText("lifeDays", `${(lifeNeeded / 8).toFixed(1)} workdays`);
      setText("lifeProduct", byId("lifeName").value.trim() || "This item");
      setText("lifePrompt", `Is this item worth ${hours}h ${minutes}m of your life?`);
      byId("lifeBar").style.width = `${clamp(lifeNeeded / 40 * 100, 0, 100)}%`;

      const cpuCost = readNumber("cpuCost");
      const cpuUses = readNumber("cpuUses");
      const perUse = cpuUses > 0 ? cpuCost / cpuUses : 0;
      const cpuFuture = cpuCost * (1.08 ** 5);
      const cpuWant = byId("cpuWant").getAttribute("aria-pressed") === "true";
      let cpuVerdict = perUse < 25 ? "Ultra Value" : perUse <= 100 ? "Fair Value" : cpuWant ? "24-Hour Cool-Down" : "Fair / Review";
      setText("cpuPerUse", formatMoney(perUse));
      setText("cpuFuture", formatMoney(cpuFuture));
      setText("cpuVerdict", cpuVerdict);

      const singlePrice = readNumber("bundleSingle");
      const singleDiscount = clamp(readNumber("bundleDiscount"), 0, 100);
      const paid = readNumber("bundlePaid");
      const free = readNumber("bundleFree");
      const need = readNumber("bundleNeed");
      const isCombo = byId("bundleComboType").getAttribute("aria-pressed") === "true";
      const discountedSingle = singlePrice * (1 - singleDiscount / 100);
      const bundleUnit = isCombo ? readNumber("bundleCombo") / Math.max(1, paid + free) : paid > 0 ? singlePrice * paid / (paid + free) : 0;
      const bundleCash = isCombo ? readNumber("bundleCombo") : paid * singlePrice;
      setText("bundleSingleUnit", formatMoney(discountedSingle));
      setText("bundleUnit", formatMoney(bundleUnit));
      setText("bundleNeedCash", formatMoney(discountedSingle * Math.max(0, need)));
      setText("bundleCash", formatMoney(bundleCash));
      const bundleVerdict = bundleCash <= discountedSingle * need ? "True Saver" : "Overbuying Myth — you spend more for items you may not need";
      setText("bundleVerdict", bundleVerdict);
      byId("bundleVerdict").className = "suite-verdict mt-5" + (bundleVerdict.startsWith("True") ? "" : " amber");

      const you = readNumber("splitYou");
      const friend = readNumber("splitFriend");
      const threshold = readNumber("splitThreshold");
      const discount = readNumber("splitDiscount");
      const combined = you + friend;
      const unlocked = combined >= threshold;
      let gap = Math.max(0, threshold - combined);
      const equal = byId("splitEqual").getAttribute("aria-pressed") === "true";
      const yourShare = unlocked ? (equal ? discount / 2 : combined > 0 ? discount * you / combined : 0) : 0;
      const friendShare = unlocked ? discount - yourShare : 0;
      setText("splitStatus", unlocked ? `Offer Unlocked! · Combined cart ${formatMoney(combined)}` : `Add ${formatMoney(gap)} more to unlock`);
      byId("splitStatus").className = "suite-verdict" + (unlocked ? "" : " amber");
      byId("splitBar").style.width = `${clamp(combined / Math.max(threshold, 1) * 100, 0, 100)}%`;
      setText("splitYourShare", formatMoney(yourShare));
      setText("splitFriendShare", formatMoney(friendShare));
      setText("splitYouPay", formatMoney(Math.max(0, you - yourShare)));
      setText("splitFriendPay", formatMoney(Math.max(0, friend - friendShare)));

      const repairCost = readNumber("repairCost");
      const repairNew = readNumber("repairNew");
      const repairAge = readNumber("repairAge");
      const repairLife = readNumber("repairLife");
      const ratio = repairNew > 0 ? repairCost / repairNew * 100 : 0;
      const remaining = repairLife > 0 ? clamp((repairLife - repairAge) / repairLife * 100, 0, 100) : 0;
      const repair = repairCost < repairNew * 0.5 && remaining > 25;
      setText("repairRatio", `${ratio.toFixed(1)}%`);
      setText("repairRemaining", `${remaining.toFixed(1)}%`);
      setText("repairVerdict", repair ? "REPAIR IT — saves money and reduces e-waste." : "REPLACE IT — the repair cost or remaining life makes it a poor bet.");
      byId("repairVerdict").className = "suite-verdict mt-5" + (repair ? "" : " amber");

    } catch (error) {
      console.error("New Smart Buyer tool error:", error);
      showToast("A new tool could not be calculated. Check the entered values.");
    }
  }

  function createReflectionBoxes() {
    const template = byId("reflectionTemplate");
    toolDefinitions.forEach((tool) => {
      const panel = byId(`panel-${tool.key}`);
      const reflection = template.content.firstElementChild.cloneNode(true);
      const question = reflection.querySelector("[data-reflection-question]");
      const label = reflection.querySelector("[data-reflection-label]");
      const textarea = reflection.querySelector("[data-reflection]");
      const headingId = `reflection-heading-${tool.key}`;
      const reflectionId = `reflection-${tool.key}`;
      reflection.setAttribute("aria-labelledby", headingId);
      reflection.querySelector(".eyebrow").id = headingId;
      question.textContent = tool.question;
      label.htmlFor = reflectionId;
      textarea.id = reflectionId;
      textarea.dataset.reflection = tool.key;
      textarea.setAttribute("aria-label", `Reflection for ${tool.title}`);
      panel.append(reflection);
    });
  }

  function readSavedProgress() {
    try {
      const stored = window.localStorage.getItem(progressStorageKey);
      if (!stored) return { version: 1, tools: {} };
      const parsed = JSON.parse(stored);
      if (!parsed || parsed.version !== 1 || !parsed.tools || typeof parsed.tools !== "object") return { version: 1, tools: {} };
      const tools = {};
      toolDefinitions.forEach((tool) => {
        const entry = parsed.tools[tool.key];
        if (!entry || typeof entry !== "object" || entry.used !== true) return;
        const snapshot = Array.isArray(entry.snapshot)
          ? entry.snapshot.filter((item) => item && typeof item.label === "string" && typeof item.value === "string")
          : [];
        tools[tool.key] = {
          used: true,
          reflection: typeof entry.reflection === "string" ? entry.reflection : "",
          snapshot
        };
      });
      return { version: 1, tools };
    } catch (error) {
      console.warn("Saved progress could not be read; continuing without it.", error);
      return { version: 1, tools: {} };
    }
  }

  function writeSavedProgress() {
    try {
      window.localStorage.setItem(progressStorageKey, JSON.stringify(savedProgress));
    } catch (error) {
      console.warn("Saved progress could not be written; the app will continue without saving.", error);
    }
  }

  function snapshotForTool(tool) {
    return tool.results.map(([id, label]) => ({
      label,
      value: byId(id)?.textContent.trim() || "—"
    }));
  }

  function renderReport() {
    const container = byId("reportEntries");
    const emptyMessage = byId("reportEmpty");
    while (container.firstChild) container.removeChild(container.firstChild);
    const usedTools = toolDefinitions.filter((tool) => savedProgress.tools[tool.key]?.used);
    emptyMessage.hidden = usedTools.length > 0;
    usedTools.forEach((tool) => {
      const entry = savedProgress.tools[tool.key];
      const article = document.createElement("article");
      article.className = "report-entry rounded-2xl border border-emerald-100/10 bg-black/20 p-4 sm:p-5";
      const heading = document.createElement("h3");
      heading.className = "display-font text-lg font-bold text-emerald-100";
      heading.textContent = tool.title;
      article.append(heading);

      const results = document.createElement("dl");
      results.className = "report-results mt-3 grid gap-2 sm:grid-cols-2";
      entry.snapshot.forEach((item) => {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        const value = document.createElement("dd");
        term.textContent = item.label;
        value.textContent = item.value;
        row.append(term, value);
        results.append(row);
      });
      article.append(results);

      const reflectionHeading = document.createElement("h4");
      reflectionHeading.className = "mt-4 text-xs font-extrabold uppercase tracking-wide text-amber-200";
      reflectionHeading.textContent = "Reflection";
      const question = document.createElement("p");
      question.className = "mt-2 text-sm font-semibold text-zinc-200";
      question.textContent = tool.question;
      const answer = document.createElement("p");
      answer.className = "report-answer mt-2 text-sm leading-6 text-zinc-300";
      answer.textContent = entry.reflection || "No reflection written yet.";
      article.append(reflectionHeading, question, answer);
      container.append(article);
    });
  }

  function recordToolUse(key) {
    const tool = toolDefinitions.find((item) => item.key === key);
    if (!tool) return;
    const previous = savedProgress.tools[key];
    savedProgress.tools[key] = {
      used: true,
      reflection: byId(`reflection-${key}`)?.value ?? previous?.reflection ?? "",
      snapshot: snapshotForTool(tool)
    };
    writeSavedProgress();
    renderReport();
  }

  function recordProgressInteraction(event) {
    const target = event.target instanceof Element ? event.target : event.target.parentElement;
    if (!target) return;
    const panel = target.closest(".tab-panel");
    if (panel) {
      recordToolUse(panel.dataset.panel);
      return;
    }
    const tab = target.closest("[data-tab]");
    if (tab) recordToolUse(tab.dataset.tab);
  }

  function refreshUsedSnapshots() {
    const usedTools = toolDefinitions.filter((tool) => savedProgress.tools[tool.key]?.used);
    if (usedTools.length === 0) return;
    usedTools.forEach((tool) => {
      savedProgress.tools[tool.key].snapshot = snapshotForTool(tool);
    });
    writeSavedProgress();
    renderReport();
  }

  function clearSavedProgress() {
    savedProgress = { version: 1, tools: {} };
    document.querySelectorAll("[data-reflection]").forEach((textarea) => { textarea.value = ""; });
    try {
      window.localStorage.removeItem(progressStorageKey);
    } catch (error) {
      console.warn("Saved progress could not be removed from storage.", error);
    }
    renderReport();
    showToast("Your saved report and reflections have been cleared.");
  }

  function registerServiceWorker() {
    const localDevelopment = window.location.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (!("serviceWorker" in navigator) || (window.location.protocol !== "https:" && !localDevelopment)) return;
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.warn("Offline support could not be enabled.", error);
    });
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
      calculateSuiteTools();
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
      if (active) {
        tab.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
        if (focus) tab.focus();
      }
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
    document.querySelectorAll("textarea:not([data-reflection])").forEach((textarea) => { textarea.value = textarea.defaultValue; });
    document.querySelectorAll("select").forEach((select) => {
      const selectedDefault = [...select.options].find((option) => option.defaultSelected);
      select.value = selectedDefault ? selectedDefault.value : select.options[0].value;
    });
    document.querySelectorAll("[data-preset]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.preset === "rice")));
    document.querySelectorAll("[data-category]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.category === "want")));
    byId("cpuWant").setAttribute("aria-pressed", "true");
    byId("cpuNeed").setAttribute("aria-pressed", "false");
    byId("bundleOfferType").setAttribute("aria-pressed", "true");
    byId("bundleComboType").setAttribute("aria-pressed", "false");
    byId("splitProp").setAttribute("aria-pressed", "true");
    byId("splitEqual").setAttribute("aria-pressed", "false");
    byId("estimatedUses").value = "20";
    cartItems = defaultCartItems.map((item) => ({ ...item }));
    nextCartItemId = 4;
    renderCartItems();
    activateTab("unit");
    recalculateAll();
    refreshUsedSnapshots();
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
      `Hours of Life: ${byId("lifeNeeded").textContent} for ${byId("lifeProduct").textContent}`,
      `Cost Per Use: ${byId("cpuPerUse").textContent}; ${byId("cpuVerdict").textContent}`,
      `Combo Check: ${byId("bundleVerdict").textContent}`,
      `Split Cart: ${byId("splitStatus").textContent}`,
      `Repair Advisor: ${byId("repairVerdict").textContent}`,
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

  function makeManifestUrl() {
    const iconSvg = "<svg xmlns='http://www.w3.org/2000/svg' width='512' height='512' viewBox='0 0 192 192'><rect width='192' height='192' rx='38' fill='#090806'/><path d='M28 34h17l19 91a12 12 0 0 0 12 10h65a12 12 0 0 0 12-9l16-62H58' fill='none' stroke='#d4af37' stroke-width='11' stroke-linecap='round' stroke-linejoin='round'/><circle cx='83' cy='158' r='10' fill='#d4af37'/><circle cx='142' cy='158' r='10' fill='#d4af37'/></svg>";
    const icon = `data:image/svg+xml,${encodeURIComponent(iconSvg)}`;
    const appUrl = new URL(window.location.href);
    appUrl.search = "";
    appUrl.hash = "";
    const manifest = { name: "Smart Buyer: Best Deal Finder", short_name: "Smart Buyer", description: "A Grade 8 financial literacy toolkit for smarter shopping decisions.", start_url: appUrl.href, scope: new URL(".", appUrl).href, display: "standalone", background_color: "#050806", theme_color: "#050806", icons: [{ src: icon, sizes: "any", type: "image/svg+xml", purpose: "any" }] };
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
    document.addEventListener("input", recordProgressInteraction);
    document.addEventListener("change", recordProgressInteraction);
    document.addEventListener("click", recordProgressInteraction);
    document.querySelectorAll("[data-tool-scroll]").forEach((button) => {
      button.addEventListener("click", () => {
        const rail = byId("toolRail");
        rail.scrollBy({
          left: button.dataset.toolScroll === "right" ? 420 : -420,
          behavior: "smooth"
        });
      });
    });
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      tab.addEventListener("click", () => activateTab(tab.dataset.tab));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const tabs = [...document.querySelectorAll("[data-tab]")];
        const nextIndex = (tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        activateTab(tabs[nextIndex].dataset.tab, true);
        recordToolUse(tabs[nextIndex].dataset.tab);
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
    document.querySelectorAll("[data-life-hours]").forEach((button) => button.addEventListener("click", () => {
      byId("lifeHours").value = button.dataset.lifeHours;
      recalculateAll();
    }));
    document.querySelectorAll("[data-cpu-uses]").forEach((button) => button.addEventListener("click", () => {
      byId("cpuUses").value = button.dataset.cpuUses;
      recalculateAll();
    }));
    byId("cpuWant").addEventListener("click", () => {
      byId("cpuWant").setAttribute("aria-pressed", "true");
      byId("cpuNeed").setAttribute("aria-pressed", "false");
      recalculateAll();
    });
    byId("cpuNeed").addEventListener("click", () => {
      byId("cpuWant").setAttribute("aria-pressed", "false");
      byId("cpuNeed").setAttribute("aria-pressed", "true");
      recalculateAll();
    });
    byId("bundleOfferType").addEventListener("click", () => {
      byId("bundleOfferType").setAttribute("aria-pressed", "true");
      byId("bundleComboType").setAttribute("aria-pressed", "false");
      recalculateAll();
    });
    byId("bundleComboType").addEventListener("click", () => {
      byId("bundleOfferType").setAttribute("aria-pressed", "false");
      byId("bundleComboType").setAttribute("aria-pressed", "true");
      recalculateAll();
    });
    byId("splitProp").addEventListener("click", () => {
      byId("splitProp").setAttribute("aria-pressed", "true");
      byId("splitEqual").setAttribute("aria-pressed", "false");
      recalculateAll();
    });
    byId("splitEqual").addEventListener("click", () => {
      byId("splitProp").setAttribute("aria-pressed", "false");
      byId("splitEqual").setAttribute("aria-pressed", "true");
      recalculateAll();
    });
    byId("splitCopy").addEventListener("click", () => {
      const text = `Split Cart Bill\nYour cart: ${formatMoney(readNumber("splitYou"))} - discount share ${byId("splitYourShare").textContent} = ${byId("splitYouPay").textContent}\nFriend cart: ${formatMoney(readNumber("splitFriend"))} - discount share ${byId("splitFriendShare").textContent} = ${byId("splitFriendPay").textContent}`;
      copyText(text, "Split bill copied. Paste it into WhatsApp.", "Clipboard access was blocked. Select the totals to copy them manually.");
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
    byId("resetButton").addEventListener("click", resetApp);
    byId("shareButton").addEventListener("click", shareSummary);
    byId("installButton").addEventListener("click", installOrDownload);
    byId("clearDataButton").addEventListener("click", clearSavedProgress);
    byId("printReportButton").addEventListener("click", () => window.print());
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
    createReflectionBoxes();
    savedProgress = readSavedProgress();
    toolDefinitions.forEach((tool) => {
      const saved = savedProgress.tools[tool.key];
      if (saved) byId(`reflection-${tool.key}`).value = saved.reflection;
    });
    bindEvents();
    const manifestLink = document.querySelector('link[rel="manifest"]') || document.createElement("link");
    manifestLink.rel = "manifest";
    manifestLink.href = makeManifestUrl();
    if (!manifestLink.parentNode) document.head.append(manifestLink);
    renderCartItems();
    recalculateAll();
    renderReport();
    registerServiceWorker();
    const loadingScreen = byId("loadingScreen");
    document.body.setAttribute("aria-busy", "false");
    loadingScreen.setAttribute("aria-hidden", "true");
    requestAnimationFrame(() => loadingScreen.classList.add("is-loaded"));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
  window.addEventListener("load", recalculateAll, { once: true });
  window.setTimeout(() => {
    const loadingScreen = byId("loadingScreen");
    if (!loadingScreen) return;
    document.body.setAttribute("aria-busy", "false");
    loadingScreen.setAttribute("aria-hidden", "true");
    loadingScreen.classList.add("is-loaded");
  }, 3000);
})();
