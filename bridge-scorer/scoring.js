/*
 * Bridge scoring rules (duplicate-style).
 *
 * A deal is scored from the declaring side's point of view, then the UI
 * credits the declaring team when the contract makes and the defending team
 * when it goes down. This keeps both team totals positive and easy to read.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BridgeScoring = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var STRAINS = {
    C: { symbol: "♣", name: "Clubs", perTrick: 20, order: 1, red: false },
    D: { symbol: "♦", name: "Diamonds", perTrick: 20, order: 2, red: true },
    H: { symbol: "♥", name: "Hearts", perTrick: 30, order: 3, red: true },
    S: { symbol: "♠", name: "Spades", perTrick: 30, order: 4, red: false },
    NT: { symbol: "NT", name: "No trumps", perTrick: 30, order: 5, red: false },
  };

  var SEATS = {
    N: { name: "North", team: "NS", short: "N" },
    E: { name: "East", team: "EW", short: "E" },
    S: { name: "South", team: "NS", short: "S" },
    W: { name: "West", team: "EW", short: "W" },
  };

  var TEAMS = {
    NS: { name: "North–South", short: "NS" },
    EW: { name: "East–West", short: "EW" },
  };

  var VULNERABILITIES = ["none", "ns", "ew", "both"];

  function teamOf(seat) {
    return SEATS[seat] ? SEATS[seat].team : null;
  }

  function otherTeam(team) {
    return team === "NS" ? "EW" : "NS";
  }

  function isVulnerable(vulnerability, team) {
    return (
      vulnerability === "both" ||
      vulnerability === String(team).toLowerCase()
    );
  }

  function contractTrickPoints(level, strain) {
    if (strain === "NT") {
      return 40 + (level - 1) * 30;
    }
    return level * STRAINS[strain].perTrick;
  }

  function doubledLabel(doubled) {
    if (doubled === 4) return "XX";
    if (doubled === 2) return "X";
    return "";
  }

  /**
   * Score one deal.
   *
   * @param {object} deal
   * @param {number} deal.level       1-7
   * @param {"C"|"D"|"H"|"S"|"NT"} deal.strain
   * @param {"N"|"E"|"S"|"W"} deal.declarer
   * @param {number} deal.tricks      0-13 tricks won by declarer's side
   * @param {"none"|"ns"|"ew"|"both"} deal.vulnerability
   * @param {1|2|4} [deal.doubled]    1 = not doubled, 2 = doubled, 4 = redoubled
   */
  function calculateScore(deal) {
    var level = Number(deal.level);
    var tricks = Number(deal.tricks);
    var doubled = Number(deal.doubled) || 1;
    var declarerTeam = teamOf(deal.declarer);
    var vulnerable = isVulnerable(deal.vulnerability, declarerTeam);

    if (
      level < 1 ||
      level > 7 ||
      !STRAINS[deal.strain] ||
      !declarerTeam ||
      !Number.isInteger(tricks) ||
      tricks < 0 ||
      tricks > 13 ||
      [1, 2, 4].indexOf(doubled) === -1
    ) {
      throw new Error("Invalid deal");
    }

    var required = level + 6;
    var made = tricks >= required;
    var basePoints = contractTrickPoints(level, deal.strain);
    var contractPoints = basePoints * doubled;
    var breakdown = [
      { label: "Contract tricks", points: contractPoints },
    ];
    var score = contractPoints;

    if (made) {
      var overtricks = tricks - required;

      if (overtricks > 0) {
        var overtrickPoints;
        if (doubled === 1) {
          overtrickPoints =
            overtricks *
            (deal.strain === "NT" ? 30 : STRAINS[deal.strain].perTrick);
        } else {
          var perOvertrick =
            doubled === 4
              ? vulnerable
                ? 400
                : 200
              : vulnerable
                ? 200
                : 100;
          overtrickPoints = overtricks * perOvertrick;
        }
        score += overtrickPoints;
        breakdown.push({ label: "Overtricks", points: overtrickPoints });
      }

      if (contractPoints >= 100) {
        var gameBonus = vulnerable ? 500 : 300;
        score += gameBonus;
        breakdown.push({ label: "Game bonus", points: gameBonus });
      } else {
        score += 50;
        breakdown.push({ label: "Part-score bonus", points: 50 });
      }

      var slamBonus = 0;
      if (level === 6) slamBonus = vulnerable ? 750 : 500;
      if (level === 7) slamBonus = vulnerable ? 1500 : 1000;
      if (slamBonus) {
        score += slamBonus;
        breakdown.push({ label: "Slam bonus", points: slamBonus });
      }

      var insult = doubled === 2 ? 50 : doubled === 4 ? 100 : 0;
      if (insult) {
        score += insult;
        breakdown.push({ label: "Doubled bonus", points: insult });
      }
    } else {
      var down = required - tricks;
      var penalty;

      if (doubled === 1) {
        penalty = down * (vulnerable ? 100 : 50);
      } else {
        var doubledPenalty;
        if (vulnerable) {
          doubledPenalty = 200 + (down - 1) * 300;
        } else {
          doubledPenalty =
            100 +
            Math.min(down - 1, 2) * 200 +
            Math.max(down - 3, 0) * 300;
        }
        penalty = doubledPenalty * (doubled === 4 ? 2 : 1);
      }

      score = -penalty;
      breakdown = [{ label: "Undertrick penalty", points: -penalty }];
    }

    var declarerMade = score >= 0;
    var scoringTeam = declarerMade ? declarerTeam : otherTeam(declarerTeam);

    return {
      score: score,
      points: Math.abs(score),
      made: made,
      declarerTeam: declarerTeam,
      scoringTeam: scoringTeam,
      vulnerable: vulnerable,
      required: required,
      tricks: tricks,
      difference: made ? tricks - required : tricks - required,
      doubling: doubledLabel(doubled),
      breakdown: breakdown,
    };
  }

  return {
    STRAINS: STRAINS,
    SEATS: SEATS,
    TEAMS: TEAMS,
    VULNERABILITIES: VULNERABILITIES,
    calculateScore: calculateScore,
    contractTrickPoints: contractTrickPoints,
    isVulnerable: isVulnerable,
    teamOf: teamOf,
    otherTeam: otherTeam,
    doubledLabel: doubledLabel,
  };
});
