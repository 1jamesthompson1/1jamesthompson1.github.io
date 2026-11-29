(function () {
  "use strict";

  var Scoring = window.BridgeScoring;
  var STORAGE_KEY = "bridge-scorer-v1";
  var numberFormat = new Intl.NumberFormat("en-NZ");

  var els = {
    scoreNS: document.getElementById("score-ns"),
    scoreEW: document.getElementById("score-ew"),
    captionNS: document.getElementById("caption-ns"),
    captionEW: document.getElementById("caption-ew"),
    dealBadge: document.getElementById("deal-badge"),
    levelRow: document.getElementById("level-row"),
    strainRow: document.getElementById("strain-row"),
    declarerTable: document.getElementById("declarer-table"),
    tricksGrid: document.getElementById("tricks-grid"),
    tricksHint: document.getElementById("tricks-hint"),
    vulRow: document.getElementById("vul-row"),
    doubleRow: document.getElementById("double-row"),
    contractLevel: document.getElementById("contract-level"),
    contractSuit: document.getElementById("contract-suit"),
    contractDouble: document.getElementById("contract-double"),
    contractHero: document.querySelector(".contract-hero"),
    preview: document.getElementById("preview"),
    addDeal: document.getElementById("add-deal"),
    undoDeal: document.getElementById("undo-deal"),
    newGame: document.getElementById("new-game"),
    history: document.getElementById("history"),
    emptyState: document.getElementById("empty-state"),
    toast: document.getElementById("toast"),
  };

  var deals = loadDeals();
  var draft = defaultDraft();
  var toastTimer = null;

  function defaultDraft() {
    return {
      level: 4,
      strain: "H",
      declarer: "S",
      tricks: null,
      vulnerability: "none",
      doubled: 1,
    };
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "deal-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9);
  }

  function isValidDeal(deal) {
    return (
      deal &&
      Number.isInteger(deal.level) &&
      deal.level >= 1 &&
      deal.level <= 7 &&
      Object.prototype.hasOwnProperty.call(Scoring.STRAINS, deal.strain) &&
      Object.prototype.hasOwnProperty.call(Scoring.SEATS, deal.declarer) &&
      Number.isInteger(deal.tricks) &&
      deal.tricks >= 0 &&
      deal.tricks <= 13 &&
      Scoring.VULNERABILITIES.indexOf(deal.vulnerability) !== -1 &&
      [1, 2, 4].indexOf(deal.doubled) !== -1
    );
  }

  function loadDeals() {
    var stored;
    try {
      stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    } catch (error) {
      return [];
    }

    if (!stored || !Array.isArray(stored.deals)) return [];

    return stored.deals.filter(isValidDeal).map(function (deal) {
      return {
        id: typeof deal.id === "string" && deal.id ? deal.id : makeId(),
        level: deal.level,
        strain: deal.strain,
        declarer: deal.declarer,
        tricks: deal.tricks,
        vulnerability: deal.vulnerability,
        doubled: deal.doubled,
      };
    });
  }

  function saveDeals() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: 1, deals: deals })
      );
    } catch (error) {
      // The game still works for this visit if storage is unavailable.
    }
  }

  function formatPoints(value) {
    return numberFormat.format(value);
  }

  function seatName(seat) {
    return Scoring.SEATS[seat].name;
  }

  function teamName(team) {
    return Scoring.TEAMS[team].name;
  }

  function contractText(deal, options) {
    var opts = options || {};
    var strain = Scoring.STRAINS[deal.strain];
    var doubled = Scoring.doubledLabel(deal.doubled);
    var parts = [String(deal.level) + " " + strain.name.toLowerCase()];
    if (doubled === "X") parts.push("doubled");
    if (doubled === "XX") parts.push("redoubled");
    if (opts.by) {
      parts.push("by " + seatName(deal.declarer));
    }
    return parts.join(" ");
  }

  function contractHTML(deal) {
    var strain = Scoring.STRAINS[deal.strain];
    var doubled = Scoring.doubledLabel(deal.doubled);
    var suitClass =
      deal.strain === "NT" ? "nt" : strain.red ? "red" : "black";

    return (
      String(deal.level) +
      '<span class="suit ' +
      suitClass +
      '">' +
      strain.symbol +
      "</span>" +
      (doubled ? '<span class="deal-x">' + doubled + "</span>" : "")
    );
  }

  function vulnerabilityLabel(vulnerability) {
    if (vulnerability === "ns") return "NS vul";
    if (vulnerability === "ew") return "EW vul";
    if (vulnerability === "both") return "Both vul";
    return "Not vul";
  }

  function buildControls() {
    var levelHTML = "";
    for (var level = 1; level <= 7; level += 1) {
      levelHTML +=
        '<button type="button" data-level="' +
        level +
        '" aria-pressed="false" aria-label="Level ' +
        level +
        '">' +
        level +
        "</button>";
    }
    els.levelRow.innerHTML = levelHTML;

    var strainHTML = "";
    Object.keys(Scoring.STRAINS).forEach(function (key) {
      var strain = Scoring.STRAINS[key];
      strainHTML +=
        '<button type="button" data-strain="' +
        key +
        '" aria-pressed="false" aria-label="' +
        strain.name +
        ' trumps">' +
        '<span class="strain-symbol">' +
        strain.symbol +
        "</span>" +
        '<span class="strain-name">' +
        strain.name +
        "</span>" +
        "</button>";
    });
    els.strainRow.innerHTML = strainHTML;

    var trickHTML = "";
    for (var tricks = 0; tricks <= 13; tricks += 1) {
      trickHTML +=
        '<button type="button" class="trick" data-tricks="' +
        tricks +
        '" aria-pressed="false" aria-label="' +
        tricks +
        " tricks\">" +
        tricks +
        "</button>";
    }
    els.tricksGrid.innerHTML = trickHTML;

    Array.prototype.forEach.call(
      els.declarerTable.querySelectorAll(".seat"),
      function (button) {
        button.setAttribute("aria-pressed", "false");
      }
    );
  }

  function setPressed(container, selector, dataKey, value) {
    Array.prototype.forEach.call(
      container.querySelectorAll(selector),
      function (button) {
        var isActive = String(button.dataset[dataKey]) === String(value);
        button.classList.toggle("active", isActive);
        button.setAttribute("aria-pressed", isActive ? "true" : "false");
      }
    );
  }

  function renderDraft() {
    var strain = Scoring.STRAINS[draft.strain];
    var doubled = Scoring.doubledLabel(draft.doubled);
    var required = draft.level + 6;

    els.contractLevel.textContent = String(draft.level);
    els.contractSuit.textContent = strain.symbol;
    els.contractSuit.className =
      "contract-suit " +
      (draft.strain === "NT" ? "nt" : strain.red ? "red" : "black");
    els.contractDouble.textContent = doubled;
    els.contractDouble.hidden = !doubled;

    setPressed(els.levelRow, "button", "level", draft.level);
    setPressed(els.strainRow, "button", "strain", draft.strain);
    setPressed(els.declarerTable, ".seat", "seat", draft.declarer);
    setPressed(els.vulRow, "button", "vul", draft.vulnerability);
    setPressed(els.doubleRow, "button", "doubled", draft.doubled);
    setPressed(els.tricksGrid, ".trick", "tricks", draft.tricks);

    Array.prototype.forEach.call(
      els.tricksGrid.querySelectorAll(".trick"),
      function (button) {
        var tricks = Number(button.dataset.tricks);
        button.dataset.zone = tricks < required ? "down" : "made";
        button.classList.toggle("required", tricks === required);
      }
    );

    if (draft.tricks === null) {
      els.tricksHint.innerHTML =
        "This contract needs <strong>" +
        required +
        "</strong> tricks. Pick how many the declaring side took.";
    } else {
      var score = Scoring.calculateScore(draft);
      if (score.made) {
        var overtricks = draft.tricks - required;
        var madeText =
          overtricks === 0
            ? "made exactly"
            : "made with <strong class=\"made-text\">" +
              overtricks +
              (overtricks === 1 ? " overtrick" : " overtricks") +
              "</strong>";
        els.tricksHint.innerHTML =
          "Taking " +
          draft.tricks +
          " of 13 — <span class=\"made-text\">" +
          madeText +
          "</span>.";
      } else {
        var down = required - draft.tricks;
        els.tricksHint.innerHTML =
          "Taking " +
          draft.tricks +
          " of 13 — <strong class=\"down-text\">down " +
          down +
          (down === 1 ? " trick" : " tricks") +
          "</strong>.";
      }
    }

    renderPreview();
    els.dealBadge.textContent = "Deal " + (deals.length + 1);
  }

  function renderPreview() {
    if (draft.tricks === null) {
      els.preview.className = "preview";
      els.preview.innerHTML =
        '<div class="preview-empty">Pick the tricks won to see the score.</div>';
      els.addDeal.disabled = true;
      return;
    }

    var score = Scoring.calculateScore(draft);
    var team = score.scoringTeam;
    var differenceText = score.made
      ? score.difference === 0
        ? "Made exactly"
        : "Made +" + score.difference
      : "Down " + Math.abs(score.difference);

    els.preview.className = "preview team-" + team.toLowerCase();
    els.preview.innerHTML =
      '<div class="preview-info">' +
      '<div class="preview-eyebrow">' +
      teamName(team) +
      " score</div>" +
      '<div class="preview-title">' +
      contractHTML(draft) +
      " by " +
      seatName(draft.declarer) +
      " · " +
      draft.tricks +
      " tricks</div>" +
      '<div class="preview-detail">' +
      differenceText +
      (score.vulnerable ? " · vulnerable" : "") +
      "</div>" +
      "</div>" +
      '<div class="preview-points">+' +
      formatPoints(score.points) +
      "</div>";

    els.addDeal.disabled = false;
  }

  function bump(element) {
    element.classList.remove("bump");
    void element.offsetWidth;
    element.classList.add("bump");
  }

  function getTotals() {
    var totals = { NS: 0, EW: 0 };
    var counts = { NS: 0, EW: 0 };

    deals.forEach(function (deal) {
      var score = Scoring.calculateScore(deal);
      totals[score.scoringTeam] += score.points;
      counts[score.scoringTeam] += 1;
    });

    return { totals: totals, counts: counts };
  }

  function renderScoreboard(bumpTeam) {
    var summary = getTotals();
    var totals = summary.totals;
    var counts = summary.counts;

    els.scoreNS.textContent = formatPoints(totals.NS);
    els.scoreEW.textContent = formatPoints(totals.EW);
    els.captionNS.textContent =
      counts.NS + (counts.NS === 1 ? " deal scored" : " deals scored");
    els.captionEW.textContent =
      counts.EW + (counts.EW === 1 ? " deal scored" : " deals scored");

    if (bumpTeam === "NS") bump(els.scoreNS);
    if (bumpTeam === "EW") bump(els.scoreEW);
  }

  function renderHistory(newDealId) {
    els.emptyState.hidden = deals.length > 0;
    els.undoDeal.disabled = deals.length === 0;

    if (deals.length === 0) {
      els.history.innerHTML = "";
      return;
    }

    var html = "";
    for (var index = deals.length - 1; index >= 0; index -= 1) {
      var deal = deals[index];
      var score = Scoring.calculateScore(deal);
      var resultLabel = score.made
        ? score.difference === 0
          ? "Made"
          : "+" + score.difference
        : "−" + Math.abs(score.difference);
      var resultClass = score.made ? "made" : "down";
      var teamClass = score.scoringTeam.toLowerCase();
      var dealNumber = index + 1;
      var aria =
        "Delete deal " +
        dealNumber +
        ": " +
        contractText(deal, { by: true }) +
        ", " +
        deal.tricks +
        " tricks";

      html +=
        '<article class="deal-row' +
        (deal.id === newDealId ? " new-deal" : "") +
        '" data-id="' +
        deal.id +
        '">' +
        '<div class="deal-index">#' +
        dealNumber +
        "</div>" +
        '<div class="deal-body">' +
        '<div class="deal-contract">' +
        contractHTML(deal) +
        '<span class="deal-result ' +
        resultClass +
        '">' +
        resultLabel +
        "</span></div>" +
        '<div class="deal-meta">' +
        seatName(deal.declarer) +
        " · " +
        deal.tricks +
        " tricks · " +
        vulnerabilityLabel(deal.vulnerability) +
        "</div>" +
        "</div>" +
        '<div class="deal-points ' +
        teamClass +
        '" title="' +
        teamName(score.scoringTeam) +
        " +" +
        formatPoints(score.points) +
        '">' +
        '<span class="points-team">' +
        score.scoringTeam +
        "</span>" +
        '<span class="points-value">+' +
        formatPoints(score.points) +
        "</span>" +
        "</div>" +
        '<button type="button" class="deal-delete" data-delete-id="' +
        deal.id +
        '" aria-label="' +
        aria +
        '">×</button>' +
        "</article>";
    }

    els.history.innerHTML = html;
  }

  function render(options) {
    var opts = options || {};
    renderScoreboard(opts.bumpTeam);
    renderHistory(opts.newDealId);
    renderDraft();
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("show");
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      els.toast.classList.remove("show");
    }, 2800);
  }

  function addDeal() {
    if (draft.tricks === null) return;

    var deal = {
      id: makeId(),
      level: draft.level,
      strain: draft.strain,
      declarer: draft.declarer,
      tricks: draft.tricks,
      vulnerability: draft.vulnerability,
      doubled: draft.doubled,
    };
    var score = Scoring.calculateScore(deal);

    deals.push(deal);
    saveDeals();

    draft = {
      level: draft.level,
      strain: draft.strain,
      declarer: draft.declarer,
      tricks: null,
      vulnerability: draft.vulnerability,
      doubled: 1,
    };

    render({ bumpTeam: score.scoringTeam, newDealId: deal.id });
    bump(els.contractHero);

    var totals = getTotals().totals;
    showToast(
      score.scoringTeam +
        " +" +
        formatPoints(score.points) +
        " · totals " +
        formatPoints(totals.NS) +
        "–" +
        formatPoints(totals.EW)
    );
  }

  function deleteDeal(id) {
    var index = deals.findIndex(function (deal) {
      return deal.id === id;
    });
    if (index === -1) return;

    var deal = deals[index];
    var confirmed = window.confirm(
      "Delete deal " +
        (index + 1) +
        " (" +
        contractText(deal, { by: true }) +
        ")?"
    );
    if (!confirmed) return;

    deals.splice(index, 1);
    saveDeals();
    render();
    showToast("Deal " + (index + 1) + " removed");
  }

  function undoDeal() {
    if (deals.length === 0) return;
    deals.pop();
    saveDeals();
    render();
    showToast("Last deal removed");
  }

  function newGame() {
    if (
      deals.length > 0 &&
      !window.confirm("Start a new game? This clears all deals and both scores.")
    ) {
      return;
    }

    deals = [];
    draft = defaultDraft();
    saveDeals();
    render();
    showToast("New game started");
  }

  function bindEvents() {
    els.levelRow.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-level]");
      if (!button) return;
      draft.level = Number(button.dataset.level);
      renderDraft();
    });

    els.strainRow.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-strain]");
      if (!button) return;
      draft.strain = button.dataset.strain;
      renderDraft();
    });

    els.declarerTable.addEventListener("click", function (event) {
      var button = event.target.closest(".seat[data-seat]");
      if (!button) return;
      draft.declarer = button.dataset.seat;
      renderDraft();
    });

    els.tricksGrid.addEventListener("click", function (event) {
      var button = event.target.closest(".trick[data-tricks]");
      if (!button) return;
      draft.tricks = Number(button.dataset.tricks);
      renderDraft();
    });

    els.vulRow.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-vul]");
      if (!button) return;
      draft.vulnerability = button.dataset.vul;
      renderDraft();
    });

    els.doubleRow.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-doubled]");
      if (!button) return;
      draft.doubled = Number(button.dataset.doubled);
      renderDraft();
    });

    els.addDeal.addEventListener("click", addDeal);
    els.undoDeal.addEventListener("click", undoDeal);
    els.newGame.addEventListener("click", newGame);

    els.history.addEventListener("click", function (event) {
      var button = event.target.closest("[data-delete-id]");
      if (!button) return;
      deleteDeal(button.dataset.deleteId);
    });
  }

  buildControls();
  bindEvents();
  render();
})();
