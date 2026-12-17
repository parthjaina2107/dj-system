"use strict";

// This grammar is intentionally closed. Text can select sources, never run code.
const PerformancePlan = (() => {
  const styles = ["bollywood","edm","house","techno","hip hop","pop","rock","trance","disco",
    "punjabi","latin","jazz","ambient","afrobeat","reggaeton","dubstep","trap","drum and bass","r&b"];
  const parts = ["vocals","drums","bass","other"];
  const normalize = s => s.toLowerCase().replace(/[-_]/g," ").replace(/\s+/g," ").trim();
  function parse(text) {
    if (/-\d/.test(text)) throw Error("Use a positive duration.");
    let input = normalize(text);
    const drop = input.match(/^drop in (\d+) (?:seconds?|secs?|s)$/);
    if (drop) {
      if (+drop[1] > 120 || +drop[1] < 1) throw Error("Choose a delay from 1 to 120 seconds.");
      return {delay:+drop[1]};
    }
    const length = input.match(/\b(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|seconds?|secs?|s|hours?|hrs?|h)\b/);
    if (!length) throw Error("Give the set a duration, such as 15 minutes.");
    const duration = +length[1] * ({h:3600,m:60,s:1}[length[2][0]]);
    if (duration < 15 || duration > 3600) throw Error("Choose 15 seconds to 60 minutes.");
    input = input.replace(length[0]," ");
    const roles = {};
    input = input.replace(/\b(?:(vocals?|drums?|bass|other)\s+(?:(?:from|on)\s+)?(?:deck\s+)?([abc])|(?:deck\s+)?([abc])\s+(vocals?|drums?|bass|other))\b/g,
      (_,p,d,e,q) => {
        const letter = (d || e).toUpperCase();
        if (roles[letter]) throw Error("Choose one part per deck.");
        roles[letter] = parts.find(part => part.startsWith(p || q));
        return " ";
      });
    const genres = styles.filter(style => {
      const match = new RegExp("\\b" + style + "\\b","g");
      if (!match.test(input)) return false;
      input = input.replace(match," ");
      return true;
    });
    const energy = input.match(/\b(chill|low|medium|party|high|club|festival)\b/)?.[1] || "party";
    const unknown = input.replace(/\b(build|make|a|an|set|mix|of|and|with|for|play|energy|please|dj|over|then|using|from|the|on|plus|create)\b/g," ")
      .replace(energy," ").replace(/[,.:+&!]/g," ").trim();
    if (unknown) throw Error("Unrecognized style or command: " + unknown);
    return {duration, genres, energy, roles};
  }
  function matches(track, genre) {
    return new RegExp("\\b"+genre+"\\b").test(normalize(track.genre || track.title));
  }
  function validate(request, tracks) {
    for (const genre of request.genres) {
      if (!tracks.some(t => matches(t,genre))) throw Error("Missing genre: " + genre + ". Tag a track or add one.");
    }
    for (const [letter,part] of Object.entries(request.roles)) {
      const t = tracks.find(t => t.letter === letter);
      if (!t) throw Error("Load Deck " + letter + " first.");
      if (!t.stems?.[part]) throw Error("Separate Deck " + letter + " first. Missing " + part + ".");
    }
    if (!tracks.length) throw Error("Load audio before building a set.");
    for (const t of tracks) {
      if (t.bpm != null && !(t.bpm >= 40 && t.bpm <= 300)) throw Error("BPM must be between 40 and 300.");
      if (!(t.duration - t.offset >= 1)) throw Error(t.title + " needs at least one second after its cue.");
    }
  }
  function select(request, pool) {
    const layered = Object.keys(request.roles).length > 0;
    const tracks = pool.filter(t => (!layered || request.roles[t.letter]) &&
      (!request.genres.length || request.genres.some(g => matches(t,g))));
    validate(request,tracks);
    return tracks;
  }
  function timeline(request, tracks) {
    validate(request,tracks);
    const {duration,energy,roles} = request;
    const layered = Object.keys(roles).length > 0;
    const bpm = tracks[0].bpm || 120;
    const beat = 60 / bpm;
    const bars = ({low:32,chill:32,medium:24,party:16,club:12,high:8,festival:8})[energy];
    const first = Math.max(1,Math.floor(duration / tracks.length / (beat*4)));
    const interval = Math.min(first,bars)*beat*4;
    const fade = Math.min(interval/3,beat*(bars >= 24 ? 8 : 4));
    if (!layered && tracks.length > 1 && duration < tracks.length * beat * 4)
      throw Error("Allow at least one bar per track or remove some tracks.");
    const events = [];
    for (let i=0; ; i++) {
      const t = tracks[i % tracks.length];
      const start = layered ? 0 : i * interval;
      if (layered ? i >= tracks.length : start >= duration) break;
      if (!layered && i >= tracks.length && duration - start < interval * 0.5) break;
      const rate = t.bpm ? bpm / t.bpm : 1;
      if (layered && (!t.bpm || rate < 0.75 || rate > 1.25))
        throw Error("Layered parts need compatible BPM. Check EQ & tempo.");
      const speed = rate >= 0.75 && rate <= 1.25 ? rate : 1;
      const span = t.duration - t.offset;
      const bar = 240 / (t.bpm || bpm);
      const length = Math.floor(span/bar)*bar || span;
      const offset = t.offset + (!layered && !t.cued ? Math.min(Math.floor(i/tracks.length)*bars,
        Math.max(0,Math.floor((span - (interval + fade)*speed)/bar))) * bar : 0);
      const lane = layered ? "ABC".indexOf(t.letter) : i % 3;
      events.push({track:t,lane,start,offset,length:length - (offset-t.offset) > 0.01 ? length - (offset-t.offset) : span,
        rate:speed, part:roles[t.letter] || "full"});
      if (tracks.length === 1) break;
    }
    events.forEach((event,i) => {
      event.fadeIn = i && !layered ? fade : 0.025;
      event.fadeOut = events[i+1] && !layered ? fade : 0.05;
      event.end = events[i+1] && !layered ? events[i+1].start + fade : duration;
    });
    return {events,bpm,duration,layered};
  }
  function dropTime(now, origin, bpm, delay) {
    const beat = 60/bpm;
    const index = Math.ceil((now + delay - origin)/beat - 1e-8);
    return {time:origin+index*beat,index:index+1,beat};
  }
  return {parse,select,timeline,dropTime,styles};
})();
if (typeof module !== "undefined") module.exports = PerformancePlan;
