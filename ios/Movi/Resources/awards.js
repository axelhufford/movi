(() => {
  // src/core/compatibility.mjs
  var known = /* @__PURE__ */ new WeakMap();
  function placesIn(list) {
    let places2 = known.get(list);
    if (!places2) {
      const map = {};
      list.forEach((m, i) => {
        map[m.id] = i / list.length;
      });
      places2 = { map, ids: Object.keys(map) };
      known.set(list, places2);
    }
    return places2;
  }
  function computeListCompatibility(myList, theirList) {
    if (!myList || !theirList || myList.length < 2 || theirList.length < 2) return null;
    const { map: myMap, ids } = placesIn(myList);
    const { map: theirMap } = placesIn(theirList);
    const sharedIds = ids.filter((id) => id in theirMap);
    if (sharedIds.length < 2) return { score: null, shared: 0 };
    const rankDiffs = sharedIds.map((id) => Math.abs(myMap[id] - theirMap[id]));
    const avgSimilarity = 1 - rankDiffs.reduce((a, b) => a + b, 0) / rankDiffs.length;
    const overlapRatio = sharedIds.length / Math.min(myList.length, theirList.length);
    const score = (avgSimilarity * 0.6 + Math.min(overlapRatio, 1) * 0.4) * 100;
    return { score: Math.round(score), shared: sharedIds.length };
  }
  function computeCompatibility(myMovies, myTv, theirMovies, theirTv) {
    const movieResult = computeListCompatibility(myMovies, theirMovies);
    const tvResult = computeListCompatibility(myTv, theirTv);
    const movieShared = movieResult ? movieResult.shared : 0;
    const tvShared = tvResult ? tvResult.shared : 0;
    const totalShared = movieShared + tvShared;
    if (totalShared < 2) return null;
    const movieScore = movieResult && movieResult.score !== null ? movieResult.score : 0;
    const tvScore = tvResult && tvResult.score !== null ? tvResult.score : 0;
    const blended = (movieScore * movieShared + tvScore * tvShared) / totalShared;
    return Math.round(blended);
  }

  // src/core/awards.mjs
  var places = /* @__PURE__ */ new WeakMap();
  function placeOf(list, id) {
    let map = places.get(list);
    if (!map) {
      map = /* @__PURE__ */ new Map();
      list.forEach((m, i) => {
        if (!map.has(m.id)) map.set(m.id, i);
      });
      places.set(list, map);
    }
    const at = map.get(id);
    return at === void 0 ? -1 : at;
  }
  var plural = (count, word) => count + " " + word + (count === 1 ? "" : "s");
  function computeTrophies(allProfiles) {
    if (!allProfiles || allProfiles.length < 2) return [];
    var trophies = [];
    function maxBy(fn, minThreshold) {
      var best = null;
      var bestVal = -Infinity;
      allProfiles.forEach(function(p) {
        var val = fn(p);
        if (val > bestVal && (!minThreshold || val >= minThreshold)) {
          best = p;
          bestVal = val;
        }
      });
      return best ? { winner: best, val: bestVal } : null;
    }
    function minBy(fn, minMovies) {
      var best = null;
      var bestVal = Infinity;
      allProfiles.forEach(function(p) {
        if (minMovies && (p.movies || []).length < minMovies) return;
        var val = fn(p);
        if (val !== null && val < bestVal) {
          best = p;
          bestVal = val;
        }
      });
      return best ? { winner: best, val: bestVal } : null;
    }
    function pctGenre(p, genre) {
      var movies = p.movies || [];
      if (movies.length < 10) return 0;
      return countGenre(p, genre) / movies.length * 100;
    }
    function countGenre(p, genre) {
      return (p.movies || []).filter(function(m) {
        return m.genre === genre;
      }).length;
    }
    function pctEra(p, minY, maxY) {
      var movies = p.movies || [];
      if (movies.length < 10) return 0;
      return countEra(p, minY, maxY) / movies.length * 100;
    }
    function countEra(p, minY, maxY) {
      return (p.movies || []).filter(function(m) {
        var y = parseInt(m.year);
        return y >= minY && y <= maxY;
      }).length;
    }
    var r = maxBy(function(p) {
      return p.movieCount || 0;
    }, 1);
    if (r) trophies.push({ emoji: "🎬", name: "Film Buff", winner: r.winner, detail: plural(r.val, "movie") });
    r = maxBy(function(p) {
      return p.tvShowCount || 0;
    }, 1);
    if (r) trophies.push({ emoji: "📺", name: "Binge King", winner: r.winner, detail: plural(r.val, "TV show") });
    r = maxBy(function(p) {
      return (p.movieCount || 0) + (p.tvShowCount || 0);
    }, 1);
    if (r) trophies.push({ emoji: "📚", name: "Completionist", winner: r.winner, detail: r.val + " total" });
    var genres = [
      { genre: "Horror", emoji: "🔪", name: "Horror Fanatic" },
      { genre: "Comedy", emoji: "😂", name: "Comedy King" },
      { genre: "Action", emoji: "💥", name: "Action Hero" },
      { genre: "Sci-Fi", emoji: "🧪", name: "Sci-Fi Nerd" },
      { genre: "Romance", emoji: "💔", name: "Hopeless Romantic" },
      { genre: "Drama", emoji: "🎭", name: "Drama Lover" }
    ];
    genres.forEach(function(g) {
      r = maxBy(function(p) {
        return pctGenre(p, g.genre);
      }, 1);
      if (r) trophies.push({ emoji: g.emoji, name: g.name, winner: r.winner, detail: Math.round(r.val) + "% " + g.genre.toLowerCase() });
    });
    r = maxBy(function(p) {
      return pctEra(p, 0, 1979);
    }, 1);
    if (r) trophies.push({ emoji: "📼", name: "Old Soul", winner: r.winner, detail: Math.round(r.val) + "% pre-1980" });
    r = maxBy(function(p) {
      return pctEra(p, 1980, 1999);
    }, 1);
    if (r) trophies.push({ emoji: "🕹️", name: "’80s/’90s Kid", winner: r.winner, detail: Math.round(r.val) + "% ’80s/’90s" });
    r = maxBy(function(p) {
      return pctEra(p, 2020, 2099);
    }, 1);
    if (r) trophies.push({ emoji: "✨", name: "Modern Critic", winner: r.winner, detail: Math.round(r.val) + "% 2020s" });
    r = maxBy(function(p) {
      var movies = (p.movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (movies.length < 5) return -Infinity;
      return movies.reduce(function(sum, m) {
        return sum + m.rating;
      }, 0) / movies.length;
    }, 0);
    if (r && r.val > -Infinity) trophies.push({ emoji: "🎯", name: "Mainstream Maven", winner: r.winner, detail: r.val.toFixed(1) + " average on TMDB" });
    r = minBy(function(p) {
      var movies = (p.movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (movies.length < 5) return null;
      return movies.reduce(function(sum, m) {
        return sum + m.rating;
      }, 0) / movies.length;
    }, 10);
    if (r) trophies.push({ emoji: "🔍", name: "Hidden Gem Hunter", winner: r.winner, detail: r.val.toFixed(1) + " average on TMDB" });
    r = maxBy(function(p) {
      var g = {};
      (p.movies || []).forEach(function(m) {
        if (m.genre) g[m.genre] = true;
      });
      return Object.keys(g).length;
    }, 3);
    if (r) trophies.push({ emoji: "🌍", name: "Globe Trotter", winner: r.winner, detail: r.val + " genres" });
    r = maxBy(function(p) {
      var years = (p.movies || []).map(function(m) {
        return parseInt(m.year);
      }).filter(function(y) {
        return y > 1900;
      });
      if (years.length < 5) return 0;
      return Math.max.apply(null, years) - Math.min.apply(null, years);
    }, 10);
    if (r) trophies.push({ emoji: "📅", name: "Time Traveler", winner: r.winner, detail: r.val + "-year span" });
    var compatScores = {};
    var bestPairScore = -1;
    var bestPair = null;
    allProfiles.forEach(function(a2) {
      compatScores[a2.uid] = { total: 0, count: 0 };
    });
    for (var i = 0; i < allProfiles.length; i++) {
      for (var j = i + 1; j < allProfiles.length; j++) {
        var a = allProfiles[i];
        var b = allProfiles[j];
        var score = computeCompatibility(a.movies || [], a.tvShows || [], b.movies || [], b.tvShows || []);
        if (score !== null) {
          compatScores[a.uid].total += score;
          compatScores[a.uid].count++;
          compatScores[b.uid].total += score;
          compatScores[b.uid].count++;
          if (score > bestPairScore) {
            bestPairScore = score;
            bestPair = [a, b];
          }
        }
      }
    }
    var hottestProfile = null;
    var hottestAvgRank = -1;
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 5) return;
      var top1Id = p.movies[0].id;
      var ranks = [];
      allProfiles.forEach(function(other) {
        if (other.uid === p.uid || !other.movies) return;
        var idx = placeOf(other.movies, top1Id);
        if (idx >= 0 && other.movies.length > 1) {
          ranks.push(idx / (other.movies.length - 1));
        }
      });
      if (ranks.length >= 1) {
        var avg = ranks.reduce(function(s, v) {
          return s + v;
        }, 0) / ranks.length;
        if (avg > hottestAvgRank) {
          hottestAvgRank = avg;
          hottestProfile = p;
        }
      }
    });
    if (hottestProfile) {
      trophies.push({ emoji: "🌶️", name: "Hottest Take", winner: hottestProfile, detail: "#1: " + hottestProfile.movies[0].title });
    }
    var crowdBest = null;
    var crowdBestAvg = -1;
    allProfiles.forEach(function(p) {
      var cs = compatScores[p.uid];
      if (cs && cs.count >= 1) {
        var avg = cs.total / cs.count;
        if (avg > crowdBestAvg) {
          crowdBestAvg = avg;
          crowdBest = p;
        }
      }
    });
    if (crowdBest) trophies.push({ emoji: "🐑", name: "Crowd Pleaser", winner: crowdBest, detail: Math.round(crowdBestAvg) + "% average match" });
    var loneBest = null;
    var loneBestAvg = Infinity;
    allProfiles.forEach(function(p) {
      var cs = compatScores[p.uid];
      if (cs && cs.count >= 1) {
        var avg = cs.total / cs.count;
        if (avg < loneBestAvg) {
          loneBestAvg = avg;
          loneBest = p;
        }
      }
    });
    if (loneBest) trophies.push({ emoji: "🐺", name: "Lone Wolf", winner: loneBest, detail: Math.round(loneBestAvg) + "% average match" });
    var contrarianBest = null;
    var contrarianGap = -1;
    var contrarianMovie = null;
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 10) return;
      p.movies.forEach(function(m, myIdx) {
        var myNorm = myIdx / (p.movies.length - 1);
        var otherNorms = [];
        allProfiles.forEach(function(other) {
          if (other.uid === p.uid || !other.movies || other.movies.length < 5) return;
          var k = placeOf(other.movies, m.id);
          if (k >= 0) otherNorms.push(k / (other.movies.length - 1));
        });
        if (otherNorms.length >= 1) {
          var avgOther = otherNorms.reduce(function(s, v) {
            return s + v;
          }, 0) / otherNorms.length;
          var gap = Math.abs(myNorm - avgOther);
          if (gap > contrarianGap) {
            contrarianGap = gap;
            contrarianBest = p;
            contrarianMovie = m;
          }
        }
      });
    });
    if (contrarianBest && contrarianMovie) {
      trophies.push({ emoji: "📏", name: "The Contrarian", winner: contrarianBest, detail: contrarianMovie.title });
    }
    if (bestPair && bestPairScore > 0) {
      trophies.push({
        emoji: "👯",
        name: "Taste Twins",
        winner: bestPair[0],
        winner2: bestPair[1],
        detail: bestPairScore + "% match"
      });
    }
    return trophies;
  }
  var TROPHY_DESCRIPTIONS = {
    "Film Buff": "Most movies ranked among the people you follow",
    "Binge King": "Most TV shows ranked among the people you follow",
    "Completionist": "Most movies and shows ranked in total",
    "Horror Fanatic": "Highest share of horror movies",
    "Comedy King": "Highest share of comedies",
    "Action Hero": "Highest share of action movies",
    "Sci-Fi Nerd": "Highest share of sci-fi movies",
    "Hopeless Romantic": "Highest share of romance movies",
    "Drama Lover": "Highest share of dramas",
    "Old Soul": "Highest share of movies from before 1980",
    "’80s/’90s Kid": "Highest share of movies from the 1980s and 1990s",
    "Modern Critic": "Highest share of movies from 2020 or later",
    "Mainstream Maven": "Highest average TMDB rating in their top 10 movies",
    "Hidden Gem Hunter": "Lowest average TMDB rating in their top 10 movies",
    "Globe Trotter": "Movies from the most genres",
    "Time Traveler": "Most years between their oldest and newest ranked movies",
    "Hottest Take": "Their #1 movie is ranked lowest by everyone else",
    "Crowd Pleaser": "Highest average match with everyone else here",
    "Lone Wolf": "Lowest average match with everyone else here",
    "The Contrarian": "Biggest gap between their place for a movie and everyone else’s",
    "Taste Twins": "The two people with the highest match"
  };
  function computePersonalBadges(allProfiles) {
    if (!allProfiles || allProfiles.length === 0) return /* @__PURE__ */ new Map();
    function pctMovieGenre(movies, genre) {
      if (!movies || movies.length < 5) return 0;
      return movies.filter(function(m) {
        return m.genre === genre;
      }).length / movies.length;
    }
    function pctTvGenre(tv, genre) {
      if (!tv || tv.length < 5) return 0;
      return tv.filter(function(m) {
        return m.genre === genre;
      }).length / tv.length;
    }
    function pctDecade(movies, min, max) {
      if (!movies || movies.length < 5) return 0;
      return movies.filter(function(m) {
        var y = parseInt(m.year);
        return y >= min && y <= max;
      }).length / movies.length;
    }
    function top10Avg(movies) {
      var rated = (movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (rated.length < 5) return null;
      return rated.reduce(function(s, m) {
        return s + m.rating;
      }, 0) / rated.length;
    }
    function distinctGenreCount(movies) {
      var g = {};
      (movies || []).forEach(function(m) {
        if (m.genre) g[m.genre] = true;
      });
      return Object.keys(g).length;
    }
    function movieYears(movies) {
      return (movies || []).map(function(m) {
        return parseInt(m.year);
      }).filter(function(y) {
        return y > 1900;
      });
    }
    function avgTitleLen(movies) {
      var items = (movies || []).slice(0, 10);
      if (items.length < 3) return null;
      return items.reduce(function(s, m) {
        return s + (m.title || "").length;
      }, 0) / items.length;
    }
    var allCands = [];
    function push(uid, label, emoji, strength, tooltip) {
      allCands.push({ uid, label, emoji, strength, tooltip });
    }
    var MOVIE_GENRES = [
      { g: "Horror", e: "🔪", l: "Horror Soul" },
      { g: "Comedy", e: "😂", l: "Laugh Track" },
      { g: "Action", e: "💥", l: "Action Junkie" },
      { g: "Sci-Fi", e: "🧪", l: "Sci-Fi Devotee" },
      { g: "Romance", e: "💘", l: "Hopeless Romantic" },
      { g: "Drama", e: "🎭", l: "Drama Seeker" },
      { g: "Animation", e: "🎨", l: "Animation Fan" },
      { g: "Thriller", e: "😱", l: "Thrill Seeker" },
      { g: "Documentary", e: "🎥", l: "Doc Enthusiast" },
      { g: "Fantasy", e: "🧙", l: "Fantasy Dreamer" },
      { g: "Mystery", e: "🕵️", l: "Sleuth" },
      { g: "Crime", e: "🔫", l: "Crime Buff" },
      { g: "Family", e: "👪", l: "Family Viewer" },
      { g: "Adventure", e: "🗺️", l: "Adventurer" },
      { g: "War", e: "⚔️", l: "War Film Fan" },
      { g: "Western", e: "🤠", l: "Wild West Fan" },
      { g: "Music", e: "🎵", l: "Music Lover" },
      { g: "History", e: "📜", l: "History Buff" }
    ];
    var TV_GENRES = [
      { g: "Comedy", e: "📺", l: "Sitcom Scholar" },
      { g: "Crime", e: "🚨", l: "Procedural Pro" },
      { g: "Drama", e: "🏆", l: "Prestige Binger" },
      { g: "Animation", e: "🕸️", l: "Anime Acolyte" },
      { g: "Reality", e: "🙈", l: "Reality Rider" },
      { g: "Documentary", e: "📄", l: "Docu-Series Devotee" },
      { g: "Sci-Fi", e: "🚀", l: "Sci-Fi Showrunner" },
      { g: "Thriller", e: "😨", l: "Edge-of-Seat Fan" },
      { g: "Fantasy", e: "🌉", l: "Fantasy Realm" },
      { g: "Action", e: "💨", l: "TV Action Fan" },
      { g: "Horror", e: "👻", l: "Scary TV Fan" },
      { g: "Romance", e: "💞", l: "TV Romantic" }
    ];
    var DECADE_DEFS = [
      { min: 1900, max: 1969, l: "Classic Cinephile", e: "🎩", era: "pre-1970" },
      { min: 1970, max: 1979, l: "’70s Rebel", e: "✌️", era: "the 1970s" },
      { min: 1980, max: 1989, l: "’80s Kid", e: "📼", era: "the 1980s" },
      { min: 1990, max: 1999, l: "’90s Kid", e: "📀", era: "the 1990s" },
      { min: 2e3, max: 2009, l: "2000s Fan", e: "💿", era: "the 2000s" },
      { min: 2010, max: 2019, l: "2010s Binger", e: "📱", era: "the 2010s" },
      { min: 2020, max: 2099, l: "Now Watcher", e: "✨", era: "2020 onwards" }
    ];
    allProfiles.forEach(function(p) {
      var mv = p.movies || [];
      var tv = p.tvShows || [];
      var uid = p.uid;
      var total = mv.length + tv.length;
      MOVIE_GENRES.forEach(function(g) {
        var pct = pctMovieGenre(mv, g.g);
        if (pct >= 0.3) push(uid, g.l, g.e, pct, Math.round(pct * 100) + "% of their ranked movies are " + g.g);
      });
      TV_GENRES.forEach(function(g) {
        var pct = pctTvGenre(tv, g.g);
        if (pct >= 0.3) push(uid, g.l, g.e, pct, Math.round(pct * 100) + "% of their ranked TV shows are " + g.g);
      });
      DECADE_DEFS.forEach(function(d) {
        var pct = pctDecade(mv, d.min, d.max);
        if (pct >= 0.3) push(uid, d.l, d.e, pct, Math.round(pct * 100) + "% of their movies are from " + d.era);
      });
      var avg = top10Avg(mv);
      if (avg !== null) {
        push(uid, "Tastemaker", "🏅", avg, "Top 10 averages " + avg.toFixed(1) + " on TMDB");
        push(uid, "Hidden Gem Hunter", "🔍", 10 - avg, "Top 10 averages " + avg.toFixed(1) + " on TMDB");
        var top5rated = mv.slice(0, 5).filter(function(m) {
          return m.rating;
        });
        if (top5rated.length >= 3) {
          var minR = Math.min.apply(null, top5rated.map(function(m) {
            return m.rating;
          }));
          push(uid, "All Killer", "💻", minR, "Nothing in their top 5 is rated below " + minR.toFixed(1) + " on TMDB");
        }
        if (mv.length >= 8) {
          var top10rated = mv.slice(0, 10).filter(function(m) {
            return m.rating;
          });
          if (top10rated.length >= 5) {
            var maxR = Math.max.apply(null, top10rated.map(function(m) {
              return m.rating;
            }));
            var minRt = Math.min.apply(null, top10rated.map(function(m) {
              return m.rating;
            }));
            push(uid, "Risk Taker", "🎲", maxR - minRt, "Top 10 ratings span " + (maxR - minRt).toFixed(1) + " points");
          }
        }
      }
      var yrs = movieYears(mv);
      if (yrs.length >= 5) {
        var span = Math.max.apply(null, yrs) - Math.min.apply(null, yrs);
        if (span >= 30) push(uid, "Time Traveler", "⏳", span, "Rankings span " + span + " years");
        var dcs = {};
        yrs.forEach(function(y) {
          dcs[Math.floor(y / 10) * 10] = true;
        });
        var dcCount = Object.keys(dcs).length;
        if (dcCount >= 5) push(uid, "Century Scholar", "🖼️", dcCount, "Movies from " + dcCount + " different decades");
      }
      if (mv.length >= 8) {
        var dg = distinctGenreCount(mv);
        if (dg >= 6) push(uid, "Genre Omnivore", "🌍", dg, "Movies from " + dg + " different genres");
      }
      if (mv.length >= 10) {
        var dg2 = distinctGenreCount(mv);
        if (dg2 <= 2) push(uid, "Specialist", "🔬", 10 - dg2, "Sticks to " + plural(dg2, "genre"));
      }
      if (mv.length >= 5) {
        var t5 = mv.slice(0, 5);
        var t5g = t5.map(function(m) {
          return m.genre;
        }).filter(Boolean);
        var t5d = t5.map(function(m) {
          return Math.floor(parseInt(m.year) / 10) * 10;
        }).filter(function(d) {
          return d > 190;
        });
        var t5l = t5.map(function(m) {
          return ((m.title || "")[0] || "").toUpperCase();
        }).filter(Boolean);
        var uniqueG = Array.from ? Array.from(new Set(t5g)) : t5g.filter(function(v, i2, a2) {
          return a2.indexOf(v) === i2;
        });
        var uniqueD = Array.from ? Array.from(new Set(t5d)) : t5d.filter(function(v, i2, a2) {
          return a2.indexOf(v) === i2;
        });
        var uniqueL = Array.from ? Array.from(new Set(t5l)) : t5l.filter(function(v, i2, a2) {
          return a2.indexOf(v) === i2;
        });
        if (t5g.length >= 4 && uniqueG.length === 1) push(uid, "True to Genre", "💡", 1, "Top 5 movies are all " + t5g[0]);
        if (t5d.length >= 4 && uniqueD.length === 1) push(uid, "Decade Loyalist", "📆", 1, "Top 5 movies are all from the " + t5d[0] + "s");
        if (t5g.length >= 5 && uniqueG.length >= 5) push(uid, "Wild Card", "🃏", 1, "Top 5 movies are from 5 different genres");
        if (t5l.length >= 5 && uniqueL.length === 1) push(uid, "Letter Locked", "📝", 1, "Top 5 all start with “" + t5l[0] + "”");
        if (t5l.length >= 5 && uniqueL.length >= 5) push(uid, "Alphabet Soup", "🔤", 1, "Top 5 start with 5 different letters");
      }
      if (mv.length >= 5) {
        var atl = avgTitleLen(mv);
        if (atl !== null) {
          push(uid, "Long Titles", "📖", atl, "Average title in their top 10 is " + Math.round(atl) + " characters");
          push(uid, "Short & Sweet", "⚡", -atl, "Average title in their top 10 is " + Math.round(atl) + " characters");
        }
      }
      if (total >= 100) push(uid, "Century Club", "📚", total, total + " titles ranked");
      if (total >= 50) push(uid, "Half Century", "📊", total, total + " titles ranked");
      if (total >= 25) push(uid, "Quarter Club", "🎖️", total, total + " titles ranked");
      if (total >= 10) push(uid, "Starter Pack", "🔖", total, total + " titles ranked");
      if (total >= 5) push(uid, "Rising Ranker", "📝", total, total + " titles ranked");
      if (total === 0) push(uid, "Fresh Face", "🌱", 0, "Nothing ranked yet");
      if (mv.length >= 10 && tv.length === 0) push(uid, "Pure Cinephile", "🎬", mv.length, mv.length + " movies, no shows");
      if (tv.length >= 10 && mv.length === 0) push(uid, "TV Evangelist", "📺", tv.length, tv.length + " shows, no movies");
      if (mv.length >= 5 && tv.length >= 5) push(uid, "Dual Threat", "⚔️", Math.min(mv.length, tv.length), mv.length + " movies and " + tv.length + " shows ranked");
      if (total >= 15 && tv.length > 0 && mv.length / tv.length >= 3) push(uid, "Film First", "🔵", mv.length / tv.length, mv.length + " movies and " + plural(tv.length, "show") + " ranked");
      if (total >= 15 && mv.length > 0 && tv.length / mv.length >= 3) push(uid, "TV First", "🟣", tv.length / mv.length, tv.length + " shows and " + plural(mv.length, "movie") + " ranked");
      var wc = p.watchlistCount || 0;
      var twc = p.tvWatchlistCount || 0;
      if (wc > 0) push(uid, "Watchlist Hoarder", "📋", wc, plural(wc, "movie") + " on their watchlist");
      if (twc > 0) push(uid, "Queue Master", "💼", twc, plural(twc, "TV show") + " on their watchlist");
      if (total >= 5) {
        var compR = total / (total + wc + twc + 1);
        push(uid, "Completionist", "🏁", compR, total + " titles ranked, " + (wc + twc) + " on their watchlist");
      }
    });
    var globalMinYr = Infinity;
    var globalMaxYr = -Infinity;
    allProfiles.forEach(function(p) {
      var yrs = movieYears(p.movies || []);
      if (!yrs.length) return;
      var mn = Math.min.apply(null, yrs);
      var mx = Math.max.apply(null, yrs);
      if (mn < globalMinYr) globalMinYr = mn;
      if (mx > globalMaxYr) globalMaxYr = mx;
    });
    allProfiles.forEach(function(p) {
      var yrs = movieYears(p.movies || []);
      if (yrs.length < 3) return;
      var mn = Math.min.apply(null, yrs);
      var mx = Math.max.apply(null, yrs);
      if (mn === globalMinYr && globalMinYr < Infinity)
        push(p.uid, "The Archaeologist", "🏺", 1e4 - mn, "Has the oldest ranked movie among the people you follow (" + mn + ")");
      if (mx === globalMaxYr && globalMaxYr > -Infinity)
        push(p.uid, "The Futurist", "🛸", mx, "Has the newest ranked movie among the people you follow (" + mx + ")");
    });
    var compat = {};
    allProfiles.forEach(function(p) {
      compat[p.uid] = { total: 0, count: 0 };
    });
    for (var i = 0; i < allProfiles.length; i++) {
      for (var j = i + 1; j < allProfiles.length; j++) {
        var a = allProfiles[i];
        var b = allProfiles[j];
        var sc = computeCompatibility(a.movies || [], a.tvShows || [], b.movies || [], b.tvShows || []);
        if (sc !== null) {
          compat[a.uid].total += sc;
          compat[a.uid].count++;
          compat[b.uid].total += sc;
          compat[b.uid].count++;
        }
      }
    }
    allProfiles.forEach(function(p) {
      var cs = compat[p.uid];
      if (!cs || cs.count < 1) return;
      var avg = cs.total / cs.count;
      push(p.uid, "Crowd Pleaser", "🐑", avg, Math.round(avg) + "% average match");
      push(p.uid, "Lone Wolf", "🐺", 100 - avg, Math.round(avg) + "% average match");
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 5) return;
      var id1 = p.movies[0].id;
      var ranks = [];
      allProfiles.forEach(function(o) {
        if (o.uid === p.uid || !o.movies) return;
        var k = placeOf(o.movies, id1);
        if (k >= 0) ranks.push(k / Math.max(o.movies.length - 1, 1));
      });
      if (ranks.length >= 1) {
        var avgR = ranks.reduce(function(s, v) {
          return s + v;
        }, 0) / ranks.length;
        push(p.uid, "Hottest Take", "🌶️", avgR, "Their #1, “" + p.movies[0].title + "”, is ranked lower by others");
      }
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 10) return;
      var bestGap = 0;
      var bestMov = null;
      p.movies.forEach(function(m, mi) {
        var myNorm = mi / Math.max(p.movies.length - 1, 1);
        var others = [];
        allProfiles.forEach(function(o) {
          if (o.uid === p.uid || !o.movies || o.movies.length < 5) return;
          var k = placeOf(o.movies, m.id);
          if (k >= 0) others.push(k / Math.max(o.movies.length - 1, 1));
        });
        if (others.length >= 1) {
          var gap = Math.abs(myNorm - others.reduce(function(s, v) {
            return s + v;
          }, 0) / others.length);
          if (gap > bestGap) {
            bestGap = gap;
            bestMov = m;
          }
        }
      });
      if (bestMov) push(p.uid, "The Contrarian", "📏", bestGap, "Ranks “" + bestMov.title + "” very differently from everyone else");
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 3) return;
      var id1 = p.movies[0].id;
      var shared = allProfiles.some(function(o) {
        return o.uid !== p.uid && (o.movies || []).slice(0, 5).some(function(m) {
          return m.id === id1;
        });
      });
      if (!shared) push(p.uid, "#1 Defender", "🛡️", 1, "“" + p.movies[0].title + "” is in nobody else’s top 5");
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 3) return;
      var id1 = p.movies[0].id;
      var cnt = allProfiles.filter(function(o) {
        return o.uid !== p.uid && (o.movies || []).slice(0, 10).some(function(m) {
          return m.id === id1;
        });
      }).length;
      if (cnt >= 1) push(p.uid, "Consensus Pick", "🤝", cnt, "“" + p.movies[0].title + "” is in " + plural(cnt, "other top 10") + " among the people you follow");
    });
    var LABEL_ORDER = [
      // Genre — movies (most distinctive personality)
      "Horror Soul",
      "Laugh Track",
      "Action Junkie",
      "Sci-Fi Devotee",
      "Hopeless Romantic",
      "Drama Seeker",
      "Animation Fan",
      "Thrill Seeker",
      "Doc Enthusiast",
      "Fantasy Dreamer",
      "Sleuth",
      "Crime Buff",
      "Family Viewer",
      "Adventurer",
      "War Film Fan",
      "Wild West Fan",
      "Music Lover",
      "History Buff",
      // Genre — TV
      "Sitcom Scholar",
      "Procedural Pro",
      "Prestige Binger",
      "Anime Acolyte",
      "Reality Rider",
      "Docu-Series Devotee",
      "Sci-Fi Showrunner",
      "Edge-of-Seat Fan",
      "Fantasy Realm",
      "TV Action Fan",
      "Scary TV Fan",
      "TV Romantic",
      // Social / comparative
      "Hottest Take",
      "#1 Defender",
      "The Contrarian",
      "Consensus Pick",
      "Crowd Pleaser",
      "Lone Wolf",
      // Year extremes
      "The Archaeologist",
      "The Futurist",
      "Time Traveler",
      "Century Scholar",
      // Top-5 patterns
      "True to Genre",
      "Decade Loyalist",
      "Wild Card",
      "Letter Locked",
      "Alphabet Soup",
      "Long Titles",
      "Short & Sweet",
      // Rating signals
      "Tastemaker",
      "Hidden Gem Hunter",
      "All Killer",
      "Risk Taker",
      // Variety / specialist
      "Genre Omnivore",
      "Specialist",
      // Decade — movies
      "Classic Cinephile",
      "’70s Rebel",
      "’80s Kid",
      "’90s Kid",
      "2000s Fan",
      "2010s Binger",
      "Now Watcher",
      // Medium ratio
      "Pure Cinephile",
      "TV Evangelist",
      "Dual Threat",
      "Film First",
      "TV First",
      // Watchlist
      "Watchlist Hoarder",
      "Queue Master",
      "Completionist",
      // Volume (from most to least)
      "Century Club",
      "Half Century",
      "Quarter Club",
      "Starter Pack",
      "Rising Ranker",
      // Catch-all
      "Fresh Face"
    ];
    var byLabel = {};
    allCands.forEach(function(c) {
      if (!byLabel[c.label]) byLabel[c.label] = [];
      byLabel[c.label].push(c);
    });
    Object.keys(byLabel).forEach(function(l) {
      byLabel[l].sort(function(a2, b2) {
        return b2.strength - a2.strength;
      });
    });
    var assigned = {};
    LABEL_ORDER.forEach(function(label) {
      (byLabel[label] || []).some(function(c) {
        if (!assigned[c.uid]) {
          assigned[c.uid] = { emoji: c.emoji, label: c.label, tooltip: c.tooltip };
          return true;
        }
      });
    });
    var usedTitles = {};
    allProfiles.forEach(function(p) {
      if (assigned[p.uid]) return;
      var picks = (p.movies || []).concat(p.tvShows || []);
      for (var fi = 0; fi < Math.min(picks.length, 5); fi++) {
        var pick = picks[fi];
        if (pick && !usedTitles[pick.id]) {
          usedTitles[pick.id] = true;
          var short = (pick.title || "").length > 22 ? pick.title.slice(0, 22) + "…" : pick.title;
          var rankLabel = fi === 0 ? "#1" : fi === 1 ? "#2" : "#" + (fi + 1);
          var rankEmoji = fi === 0 ? "🥇" : fi === 1 ? "🥈" : "🥉";
          assigned[p.uid] = { emoji: rankEmoji, label: rankLabel + ": " + short, tooltip: "Top pick: " + pick.title };
          return;
        }
      }
      var top = picks[0];
      if (top && top.genre) {
        assigned[p.uid] = { emoji: "🎞️", label: top.genre + " Fan", tooltip: "Their top pick is " + top.genre };
      } else if (top && parseInt(top.year) > 0) {
        var dec = Math.floor(parseInt(top.year) / 10) * 10;
        assigned[p.uid] = { emoji: "📅", label: "Rooted in the " + dec + "s", tooltip: "Top pick from " + top.year };
      } else {
        assigned[p.uid] = { emoji: "🎫", label: "Getting Started", tooltip: "Building their list" };
      }
    });
    var result = /* @__PURE__ */ new Map();
    allProfiles.forEach(function(p) {
      result.set(p.uid, assigned[p.uid] || { emoji: "🌱", label: "Fresh Face", tooltip: "Nothing ranked yet" });
    });
    return result;
  }

  // src/core/awards-ios.mjs
  globalThis.moviAwards = (json) => {
    const people = JSON.parse(json);
    return JSON.stringify({
      trophies: computeTrophies(people).map((t) => ({
        emoji: t.emoji,
        name: t.name,
        detail: t.detail,
        about: TROPHY_DESCRIPTIONS[t.name] || "",
        winners: [t.winner, t.winner2].filter(Boolean).map((p) => p.uid)
      })),
      badges: Object.fromEntries(computePersonalBadges(people))
    });
  };
})();
