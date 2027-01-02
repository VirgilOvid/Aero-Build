import { ergReport, sensorCsv } from "./meters.mjs";
import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import { version } from "./package.json";
import { usePadNavigation } from "./usePadNavigation";
import { ask, leaveUnsaved, Question, unsaved } from "./Ask.jsx";
import { onDay, SideMenu, title, useRemembered } from "./Desk.jsx";
import DeskCalendar, { weekOf } from "./DeskCalendar.jsx";
import DeskDevices from "./DeskDevices.jsx";
import { RideCompleteDialog, ScheduleDialog } from "./DeskDialogs.jsx";
import {generate,selections} from "./compose.mjs";
import {styleOf,variants} from "./variety.mjs";
import {useData,remember,ratings} from "./riderStore.mjs";
import {reconcile,capability} from "./riderData.mjs";
import {useDigests} from "./useDigests.js";
import {BESTS} from "./progress.mjs";
import {healthDays} from "./sources.mjs";
import HistoryPanel from "./HistoryPanel.jsx";
import DeskLibrary from "./DeskLibrary.jsx";
import DeskSettings from "./DeskSettings.jsx";
import DeskToday, { Notice } from "./DeskToday.jsx";
import MobileCalendar from "./MobileCalendar.jsx";
import { InterruptedRide, RideCompleteSheet, ScheduleSheet, shortDay } from "./MobileDialogs.jsx";
import MobileLibrary from "./MobileLibrary.jsx";
import PlanPage from "./PlanPage.jsx";
import MobileProfile from "./MobileProfile.jsx";
import { RideSheet, workoutOf } from "./MobileRideSheet.jsx";
import MobileDevices from "./MobileDevices.jsx";
import {useAndroidUpdates} from "./MobileUpdates.jsx";
import MobileSettings, { CoachSheet, CorosSheet, IntervalsSheet } from "./MobileSettings.jsx";
import MobileToday from "./MobileToday.jsx";
import Progress from "./Progress.jsx";
import PlanChange, { planQuestion } from "./PlanChange.jsx";
import TimeOff from "./TimeOff.jsx";
import { adaptPlan, applyChanges, countOn } from "./adapt.mjs";
import { doubtTest, ftpAdvice, ftpReason, learnRatio, rampRatio } from "./ftp.mjs";
import { brokenOff, byLevel, cutShort, kindOf, lowestFirst, levelsLost, USUAL_EFFORT } from "./levels.mjs";
import { moveHard, recoverySigns, undoMove, USUAL_DAYS } from "./recovery.mjs";
import { daysRidden, dayShows, isDone, longestRide, nameOf, recentMinutes, sameRide } from "./outside.mjs";
import { daysAway, keepGoing, replacePlan, takeTimeOff, withoutTimeOff } from "./timeoff.mjs";
import Guide from "./space/Guide.jsx";
import { useSpaceOn } from "./space/on.jsx";
import Ship, { RideBanked, the } from "./space/Ship.jsx";
import { withRuns } from "./space/others.mjs";
import { expedition, weekState } from "./space/rules.mjs";
import { useSpace } from "./space/useSpace.js";
import { byHand, calendarOf, matchSessions, nextSession, onlyHere } from "./sessions.mjs";
import { AFTERWARDS, aimOf, easyAfter, partsOf, pauseSessions, recentSport, replaceSessions, sportWorkout } from "./sports.mjs";
import { useSessions } from "./useSessions.js";
import { offerId } from "./offers.mjs";
import { Recordings } from "./Sessions.jsx";
import { SportLibrary, SportTabs } from "./SportLibrary.jsx";
import { kindOf as sportKind, timeOf } from "./totals.mjs";
import { sportOfGoal } from "./volume.mjs";
import { useLevels } from "./useLevels.js";
import { FIRST, notIn } from "./past.mjs";
import { past as pastStore, usePast } from "./pastStore.mjs";
import { isFromCoros, withoutTwins } from "./corosData.mjs";
import { useCoros } from "./useCoros.js";
import { useIcuPlan } from "./useIcuPlan.js";
import { useOutside } from "./useOutside.js";
import {
  KINDS,
  LEVEL_RULES,
  addDaysStr,
  daysBetween,
  planOver,
  recountLevels,
  riderLevels,
  calculateRampTestResult,
  computeLocalLoadState,
  createRampTestWorkout,
  evaluatePostRideAdaptation,
  evaluateReadiness,
  isTired,
  movePlanned,
} from "./planner.mjs";
import {
  parseQuery,
  describeQuery,
  searchLibrary,
  alternatesFor,
  alternativesFor,
  copyOf,
  libraryId,
  coachQuery,
  selectedChips,
  overrideQuery,
  trainNow,
} from "./search.mjs";
import { lastTab, AppBar, NavBar } from "./AndroidShell";
import { FileSheet } from "./Files.jsx";
import { pressBack, useBack } from "./back.mjs";
import { account } from "./account.mjs";
import { AccountSheet } from "./Account.jsx";
import { faults } from "./faults.mjs";
import { useFaultReports, useFaults } from "./useFaults.js";
import { familyOf, newId, replaceIn, versions } from "./custom.mjs";
import WorkoutPage, { PAGE_TITLE } from "./WorkoutPage.jsx";
import { newRider, noteRides, noteWorkouts, reload, useSaved } from "./saved.mjs";
import { android } from "./platform.mjs";
import { listed } from "./filters.mjs";
import WorkoutHUD from "./WorkoutHUD";
import { formatTime } from "./IntervalProfileChart";
import { BUILTIN } from "./builtin.mjs";
import { namedRecipe, rename } from "./names.mjs";
import { FOCUSED } from "./focused.mjs";
import { trainerTests } from "./workouts/trainer-tests.mjs";
import packed from "./workouts/library.dat?url";
import { readLibrary } from "./library.mjs";
import { api, recordings, download } from "./services.mjs";
import { modes, readiness, useHardware } from "./Devices";
import { useProviders } from "./Providers";
import StartSurvey from "./StartSurvey.jsx";
import { switchRider, useRiders } from "./Riders.jsx";
import Welcome from "./Welcome.jsx";
import {
  dayKey,
  recommend,
  rideSummary,
  tcx,
  workout as buildWorkout,
  findWorkout,
  needsUpdate,
  fitWorkout,
  libraryOf,
} from "./training.mjs";
// ============================================================================
// 1. ERROR BOUNDARY
// ============================================================================
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }
  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || "Something went wrong",
    };
  }
  componentDidCatch(error, info) {
    console.error("AERO Runtime Error:", error, info);
    faults.note(error, info.componentStack);
    if (faults.get().may) void faults.settle();
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white/5 border border-rose-500/40 p-6 text-center space-y-4">
            <div className="text-rose-400 font-extrabold text-lg">
              Aero ran into a problem
            </div>
            <p className="text-sm text-slate-300">{this.state.errorMessage}</p>
            <button
              onClick={() =>
                this.setState({ hasError: false, errorMessage: "" })
              }
              className="px-4 py-2 bg-[#dc3025] text-white font-bold text-sm"
            >
              Try again
            </button>
            <SendReport />
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/** Somebody may still come back to the cool-down. */
const COME_BACK = 30 * 60e3;
/** Whether a ride has all of its work. A ramp test has its own question, about the FTP. */
const rodeAll = (ride) => !!ride && !ride.workout.isRampTest && !cutShort({ ...ride, seconds: ride.elapsedSec }, ride.workout, ride.samples);

/** Under an error that stopped the screen, until the rider has answered. */
function SendReport() {
  const { may, waiting } = useFaults();
  return may === undefined && waiting.length ? (
    <button className="block mx-auto text-sm text-slate-300 underline" onClick={() => void faults.allow(true)}>
      Send report
    </button>
  ) : null;
}

// ============================================================================
// Application shell
// ============================================================================
function AeroTrainerApp({ notice, onRestore }) {
  const spaceOn = useSpaceOn();
  const [activeTab, setActiveTab] = useState("today"); // or planner, calendar, library, progress, ship, devices, settings; on Android also profile
  // On Android each tab keeps its scroll position, and tapping the open tab
  // returns to the top.
  const scrolls = useRef({});
  const profileFrom = useRef("today");
  const devicesFrom = useRef("today");
  const [planEdit, setPlanEdit] = useState(""); // "edit", "new" or "again" (PlanPage)
  const [making, setMaking] = useState(null); // The workout editor in the Library: { how, from } (WorkoutPage.jsx)
  const [openAt, setOpenAt] = useState(""); // The workout to show in the Library after it
  async function leaveMaking() {
    if (!(await leaveUnsaved())) return;
    if (!android) setOpenAt(making.from?.id ?? "");
    setMaking(null);
  }
  function makeWorkout(how, from) {
    scrolls.current.library = window.scrollY;
    setOpenAt("");
    setMaking({ how, from });
  }
  async function openTab(id) {
    if (id === "library" && making) return leaveMaking();
    if (id === activeTab) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (unsaved.now && !(await leaveUnsaved())) return;
    scrolls.current[activeTab] = window.scrollY;
    if (id === "profile" && !["settings", "progress"].includes(activeTab)) profileFrom.current = activeTab;
    if (id === "devices") devicesFrom.current = activeTab;
    setPlanEdit("");
    setActiveTab(id);
  }
  const goUp = () => {
    if (making) return leaveMaking();
    if (activeTab === "planner" && planEdit) return setPlanEdit("");
    openTab(
      activeTab === last
        ? "today"
        : ["settings", "progress"].includes(activeTab)
        ? "profile"
        : activeTab === "profile"
          ? profileFrom.current
          : activeTab === "devices"
            ? devicesFrom.current
            : "today",
    );
  };
  useBack(android && activeTab !== "today", goUp, true);
  useEffect(() => {
    if (activeTab !== "planner") setPlanEdit("");
    if (activeTab !== "library") {
      setMaking(null);
      setOpenAt("");
    }
    if (android && activeTab !== "calendar") setCalendarAt(null);
  }, [activeTab]);
  useEffect(() => {
    window.scrollTo(0, (android && !making && scrolls.current[activeTab]) || 0);
  }, [activeTab, planEdit, making]);
  useEffect(() => {
    if (android) window.aero.ready();
  }, []);
  const [toast, setToast] = useState(null);
  // Desktop: a newer version (desktop/updater.ts).
  const [update, setUpdate] = useState({});
  useEffect(() => {
    if (android || !window.aero?.updates) return;
    const off = window.aero.listen((event) => event.type === "update" && setUpdate(event));
    window.aero
      .updates()
      .then((now) => {
        setUpdate(now);
        if (now.updated) showToast("Updated to " + now.updated.replace(/^v/, ""));
      })
      .catch(() => {});
    return off;
  }, []);
  async function applyUpdate() {
    if (update.ready && !(await leaveUnsaved())) return;
    const { error } = await (update.ready ? window.aero.installUpdate() : window.aero.downloadUpdate());
    if (error && activeTab !== "settings") showToast(error);
  }

  // Athlete Profile & Preferences
  const [profile, setProfile] = useSaved("profile");
  const data=useData()
  const [historyOpen,openHistory]=useState(false)
  const [style,setStyle]=useState("")
  const [enjoyment,setEnjoyment]=useState(null)
  useEffect(()=>{const open=()=>openHistory(true);window.addEventListener("aero-history",open);return ()=>window.removeEventListener("aero-history",open)},[])

  const riders = useRiders(profile);

  const [syncMessage, setSyncMessage] = useState("");
  const [activities, setActivities] = useState([]);
  const [since, setSince] = useState(""); // The first day of these
  const [sheet, setSheet] = useState(""); // Android: "account", "intervals", "coros" or "coach"
  // Desktop: the group of settings, and the day or the view of the calendar, to open at.
  const [settingsAt, setSettingsAt] = useState("");
  const [calendarAt, setCalendarAt] = useState(null);
  const [openRide, setOpenRide] = useState(""); // The one whose details are open
  function openSettings(group) {
    setSettingsAt(group);
    setActiveTab("settings");
  }
  function openCalendar(at) {
    setCalendarAt(at);
    setActiveTab("calendar");
  }
  const openAccount = () => (android ? setSheet("intervals") : openSettings("connections"));

  const [libSearch, setLibSearch] = useState("");
  const [libZones, setLibZones] = useState([]);
  const [libFavOnly, setLibFavOnly] = useState(false);
  const [favorites, setFavorites] = useSaved("favorites");
  const [ranges, setRanges] = useState({});
  const [alternativeView, setAlternativeView] = useState(null);
  function findAlternatives(anchor, kind = "Similar") {
    setAlternativeView({ anchor, kind });
    setActiveTab("library");
    window.scrollTo(0, 0);
  }
  const [libSort, setLibSort] = useState(""); // "" is by itself: see sortedBy
  useBack(!!alternativeView && activeTab === "library", () => setAlternativeView(null));
  const [scheduleModalWorkout, setScheduleModalWorkout] = useState(null);
  const [moveFrom, setMoveFrom] = useState(""); // The day of a planned ride that moves.
  function openSchedule(workout, from = "") {
    setMoveFrom(from);
    setScheduleModalWorkout(workout);
  }
  // Another ride for today. A plan keeps it, and remembers what it replaced.
  const [chosen, setChosen] = useState(null);
  const [replaced, setReplaced] = useRemembered("replaced", null);
  const [rideAnyway, setRideAnyway] = useState("");
  const [addTo, setAddTo] = useState("");
  const addFrom = useRef("today");
  const swapFor = useRef(""); // The run that the chosen one replaces
  const [chosenSport, setLibSport] = useState("");
  /** The Library, to choose a workout for this day. */
  function chooseFor(day, from, { sport = "", swap = "" } = {}) {
    addFrom.current = from;
    swapFor.current = swap;
    clearFilters();
    setActiveTab("library");
    setLibSport(sport);
    setAddTo(day);
  }
  /** Back to the day that it was for. */
  const leaveAdd = () => (addFrom.current === "today" ? setActiveTab("today") : openCalendar({ day: addTo }));
  useEffect(() => {
    if (activeTab === "library") return;
    setAddTo("");
    setLibSport("");
    swapFor.current = "";
  }, [activeTab]);
  useBack(!!addTo && activeTab === "library", leaveAdd);
  useBack(!!making, leaveMaking);
  useBack(!!scheduleModalWorkout, () => setScheduleModalWorkout(null));

  // Active Live Workout Session & Post-Ride RPE Modal
  const [activeWorkoutSession, setActiveWorkoutSession] = useState(null);
  const [rpeSummary, setRpeSummary] = useState(null);
  const [selectedRpe, setSelectedRpe] = useState(USUAL_EFFORT);
  const [failureCause, setFailureCause] = useState("");
  const [applyRampFtp, setApplyRampFtp] = useState(false);
  const [importedFtp, setImportedFtp] = useState(null);
  usePadNavigation(!activeWorkoutSession, {
    onBack: pressBack,
  });

  /** With `undo`, the message has a button for it and stays longer. */
  const showToast = useCallback((msg, undo) => {
    const shown = { msg, undo };
    setToast(shown);
    setTimeout(() => setToast((t) => (t === shown ? null : t)), undo ? 8000 : 3200);
  }, []);
  const message = (className) =>
    toast && (
      <div className={android ? "app-toast" : className} role="status">
        {toast.msg}
        {toast.undo && (
          <button
            type="button"
            onClick={() => {
              setToast(null);
              toast.undo();
            }}
          >
            Undo
          </button>
        )}
      </div>
    );

  useEffect(() => {
    if (notice) showToast(notice);
  }, []);

  const provider = useProviders(showToast);
  // Riders choose these in the setup on first start, and later in Settings.
  const intervalsOn = profile.useIntervals !== false;
  const aiOn = profile.useAi !== false;
  const intervalsApiKey = (intervalsOn && provider.data.intervals?.trim()) || "";
  const switchConnection = (name) => (on) => setProfile((prev) => ({ ...prev, [name]: on }));
  const [catalog, setCatalog] = useState([]);
  const [importing, setImporting] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [custom, setCustom] = useState([]);
  const imported = useRef(null); // Until they are loaded, nothing is known to have changed.
  /** `changed` is for what the rider did, here or on a computer in the home network. */
  function showImported(rows, changed) {
    if (changed && imported.current) noteWorkouts(imported.current, rows);
    imported.current = rows;
    setCustom(rows);
  }
  const [customMessage, setCustomMessage] = useState("");

  const [monthly, setMonthly] = useState(false);
  const [pickedSource, setSource] = useState("");
  const [page, setPage] = useState(0);
  // The rider can go back to the large catalog from before Aero had its own.
  const fullCatalog = profile.fullCatalog === true;
  const source = pickedSource === "Domestique" && !fullCatalog ? "" : pickedSource;
  const focused = useMemo(
    () => [...FOCUSED.map((row) => namedRecipe(row, profile.workoutNames)), ...trainerTests].map(buildWorkout),
    [profile.workoutNames],
  );
  const full = useMemo(() => [...BUILTIN, ...trainerTests, ...catalog].map(buildWorkout), [catalog]);
  const styleWorkouts = useMemo(
    () => variants(buildWorkout).map(w => namedRecipe(w, profile.workoutNames)),
    [profile.workoutNames],
  );
  /** Saves a workout from the editor. An edited one is a new version (custom.mjs), which the
   * coming days and the favorites change to. */
  async function saveWorkout(values, before) {
    const id = newId(before);
    const row = { id, source: "Local", ...values };
    const rides = new Set(logs.map((log) => libraryId(log.workoutId)));
    const old = before ? imported.current.map((r) => r.id).filter((r) => familyOf(r) === familyOf(before) && !rides.has(r)) : [];
    const data = await api("import-files", { save: row, remove: old });
    showImported(data.rows, true);
    if (before) {
      const same = (one) => (one && familyOf(libraryId(one.id)) === familyOf(before) ? { ...one, id } : one);
      const ridden = new Set(logs.filter((log) => log.workoutId === plans[log.dateLabel]).map((log) => log.dateLabel));
      const next = replaceIn({ plans, favorites }, before, id, ridden, today);
      setPlans(next.plans);
      setFavorites(next.favorites);
      setChosen(same);
      if (replaced) setReplaced(same(replaced));
    }
    clearFilters();
    setSource("Local");
    setCustomMessage("");
    scrolls.current.library = 0;
    setOpenAt(id);
    setMaking(null);
    showToast("Workout saved");
  }
  async function importFiles(selected = [], remove = "") {
    setImporting(true);
    try {
      if (selected.length > 50 || selected.some((f) => f.size > 500000))
        throw Error("50 files at most, 500 kB each");
      const files = await Promise.all(
        selected.map(async (f) => ({ name: f.name, text: await f.text() })),
      );
      const data = await api("import-files", {
        files,
        // With its older versions
        remove: remove && imported.current.map((row) => row.id).filter((id) => familyOf(id) === familyOf(remove)),
        ftp: profile.ftp,
      });
      showImported(data.rows, true);
      if (selected.length) {
        clearFilters();
        setSource("Local");
        setCustomMessage(
          data.added +
            " new • " +
            data.rows.length +
            " saved" +
            (data.skipped.length
              ? " • could not open " + data.skipped.join(", ")
              : ""),
        );
      }
      if (remove) {
        const others = (id) => familyOf(libraryId(id)) !== familyOf(remove); // Also in other lengths
        setFavorites((old) => old.filter(others));
        setPlans((old) =>
          Object.fromEntries(
            Object.entries(old).filter(([, id]) => others(id)),
          ),
        );
        setCustomMessage("Workout removed");
      }
    } catch (e) {
      setCustomMessage(e.message);
    } finally {
      setImporting(false);
    }
  }
  useEffect(() => {
    fetch(packed)
      .then(readLibrary)
      .then(setCatalog)
      .catch((e) => setCatalogError(e.message));
    api("import-files")
      .then((result) => showImported(result.rows))
      .catch((e) => setCustomMessage(e.message));
  }, []);
  const [plans, setPlans] = useSaved("plans");
  const [planMeta, setPlanMeta] = useSaved("planMeta");
  const [logs, setLogs] = useState([]);
  const openedRide = openRide && logs.find((log) => log.id === openRide);
  const onScreen = useRef(logs);
  onScreen.current = logs;
  const [pending, setPending] = useState(null);
  const [archiveReady, setArchiveReady] = useState(false);
  useEffect(() => {
    Promise.all([recordings("logs"), recordings("get", "pending")])
      .then(([list, recovery]) => {
        setLogs(list);
        setPending(recovery);
        setArchiveReady(true);
      })
      .catch((e) =>
        showToast("Could not open the saved rides • " + e.message),
      );
  }, [showToast]);
  /** After a sync with the account, or `nearby` with the phone or the computer. */
  const loadSynced = useCallback((nearby) => {
    const before = onScreen.current;
    Promise.all([recordings("logs"), recordings("deleted")])
      .then(([list, deleted]) => {
        const there = new Set(list.map((l) => l.id));
        const gone = new Set(deleted.filter((id) => !there.has(id)));
        // A ride that ended meanwhile may not be in the list yet, so it stays.
        setLogs((old) => [...old.filter((l) => !there.has(l.id) && !gone.has(l.id)), ...list]);
        // Deleted on the phone or the computer. The account needs to know too.
        const news = before.filter((l) => gone.has(l.id)).map((l) => l.id);
        if (nearby && news.length) noteRides(...news);
      })
      .catch(() => {});
    api("import-files")
      .then((result) => showImported(result.rows, nearby))
      .catch(() => {});
  }, []);
  useEffect(() => {
    const stop = account.onData(() => loadSynced(false));
    void account.start();
    return stop;
  }, []);
  useEffect(() => {
    let { again } = account.info();
    return account.watch(() => {
      if (account.info().again && !again) showToast("Signed out. Sign in again in Settings.");
      ({ again } = account.info());
    });
  }, []);
  const [today, setToday] = useState(dayKey());
  useEffect(() => {
    const id = setInterval(() => setToday(dayKey()), 30000);
    return () => clearInterval(id);
  }, []);
  const recentLogs = useMemo(
    () => logs.filter((l) => l.dateLabel >= dayKey(-6) && l.dateLabel <= today),
    [logs, today],
  );
  const hw = useHardware(
    showToast,
    activeTab === "devices" || !!activeWorkoutSession,
  );
  const hardware = hw.state;
  useEffect(() => {
    if (hardware.synced) loadSynced(true);
  }, [hardware.synced, loadSynced]);
  // Nothing changes during a ride, and until it is saved.
  useEffect(() => account.pause(!!activeWorkoutSession || !!rpeSummary), [activeWorkoutSession, rpeSummary]);
  useFaultReports(!!activeWorkoutSession || !!rpeSummary);

  const [asking, setAsking] = useState(null); // The session that waits for the rider's answer.
  function launch(session) {
    if (!archiveReady) {
      showToast("Rides are still loading");
      return;
    }
    // Its recording would take the place of the one that waits for an answer.
    if (rpeSummary) return;
    if (pending && !session.resume) {
      showToast("Save or finish the last ride first");
      if (!android) setActiveTab("today");
      window.scrollTo(0, 0);
      return;
    }
    // A trainer test is about the trainer.
    if (!session.resume && !session.workout.isTrainerTest && session.feeling == null) {
      setAsking(session);
      return;
    }
    setAsking(null);
    // A late profile refresh must never change power targets during a ride.
    if (syncRequest.current) {
      syncRequest.current.abort();
      syncRequest.current = null;
      setSyncing(false);
      setSyncMessage("Import stopped for the ride");
    }
    setToast(null);
    setActiveWorkoutSession(session);
  }
  const [reading, setReading] = useState(false); // The game's guide, once more.
  const [banked, setBanked] = useState(null); // What the ride that just ended paid.
  useBack(!!banked, () => setBanked(null));
  const connectedSensorCount = Object.keys(hardware.devices).length;
  // Like every other ride, also without a trainer: the player has a button to connect one.
  const startRampTest = () => launch({ workout: createRampTestWorkout(profile.ftp), scale: 100 });
  const [wellness, setWellness] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [pref, setPref] = useState(() => coachQuery(""));
  const tiredToday = recentLogs.some((l) => l.dateLabel === today && isTired(l.feeling));
  const { time: timeChip, focus: vibeChip } = selectedChips(pref);
  const [swap, setSwap] = useState(false);
  // Rides that only another app has. Aero's own come back from Intervals.icu too.
  // The newest ones are in both, and those from Intervals.icu go first.
  const past = usePast();
  const coros = useCoros({
    vault: provider.vault,
    ready: archiveReady && !activeWorkoutSession && !rpeSummary,
    known: () => [...past.list.filter((a) => !isFromCoros(a)), ...activities, ...logs.map((l) => ({ start: new Date(l.start).toISOString(), seconds: l.seconds }))],
    notify: showToast,
  });
  // The ones from COROS are only in the history. The newest count like those from Intervals.icu.
  const recorded = useMemo(
    () => withoutTwins([...past.list.map((a) => (coros.since && isFromCoros(a) && a.day >= coros.since ? { ...a, kept: false } : a)), ...activities]),
    [past.list, activities, coros.since],
  );
  /** The first day from which every workout is here, whichever app has them */
  const allSince = since || coros.since;
  const groups=useMemo(()=>reconcile([...recorded,...Object.values(data.rides)],data.rules),[recorded,data.rides,data.rules])
  const history=useMemo(()=>groups.filter(g=>g.best).map(g=>g.best),[groups])
  const elsewhere=useMemo(()=>notIn(logs,history,sameRide),[history,logs])
  const {digests:localProfiles,left:profilesLeft}=useDigests(logs)
  const ability=useMemo(()=>capability([...elsewhere.filter(a=>!data.rules[a.id]?.model),...logs.flatMap(l=>{
    const best=localProfiles[l.id]?.best
    return best?.some(p=>p>0)&&Number.isFinite(l.start)?[{start:new Date(l.start).toISOString(),coverage:1,curve:Object.fromEntries(BESTS.map(([s],i)=>[s,best[i]]))}]:[]
  })]),[elsewhere,data.rules,logs,profilesLeft])
  const coachProfile=useMemo(()=>({...profile,variety:data.prefs,historyAbility:ability}),[profile,data.prefs,ability])
  const rideDays = useMemo(() => daysRidden(logs, elsewhere, today), [logs, elsewhere, today]);
  const lost = useMemo(() => levelsLost(rideDays, profile.levelsDay, today), [rideDays, profile, today]);
  const levels = useMemo(() => riderLevels(profile, { lost }), [profile, lost]);

  const [batch, setBatch] = useState(null);
  const generated = useMemo(
    () => selections(buildWorkout, coachProfile, levels, Math.floor(Date.parse(today) / 86400000)),
    [coachProfile, levels, today],
  );
  function composeBatch({ kind, min, style }) {
    const seed = (batch?.seed ?? -1) + 1;
    const options = { kind, min, seed, style, rider: coachProfile, levels };
    let rows = generate(buildWorkout, { ...options, recent: batch?.rows });
    if (!rows.length) rows = generate(buildWorkout, options);
    clearFilters();
    setBatch({ kind, min, style, rows, seed });
  }
  const WORKOUT_LIBRARY = useMemo(() => {
    const [used, others] = fullCatalog ? [full, focused] : [focused, full];
    const { rows, older } = versions(custom);
    return libraryOf([...used, ...styleWorkouts, ...generated, ...rows.map(buildWorkout)], [...others, ...older.map(buildWorkout)]);
  }, [fullCatalog, focused, full, styleWorkouts, generated, custom]);
  const CALENDAR_LIBRARY = useMemo(
    () => libraryOf([...WORKOUT_LIBRARY, createRampTestWorkout(profile.ftp)], WORKOUT_LIBRARY.others),
    [WORKOUT_LIBRARY, profile.ftp],
  );
  const recounting = useLevels({ ready: archiveReady && !activeWorkoutSession && !rpeSummary, logs, library: WORKOUT_LIBRARY, profile, setProfile });
  const manager=historyOpen&&<HistoryPanel data={data} logs={logs} groups={groups} ability={ability} ftp={profile.ftp} android={android} icu={intervalsApiKey} close={()=>openHistory(false)}/>
  const dailyHealth=useMemo(()=>intervalsOn&&wellness?.day===today?wellness:healthDays(data.wellness,today),[wellness,intervalsOn,data.wellness,today])
  const sessions = useSessions({ activities: history, since: archiveReady ? allSince : "", today, profile });
  // Runs and swims that were checked off count in every list and chart, as those of a watch do.
  const hand = useMemo(() => byHand(sessions.all, profile), [sessions.all, profile.runPace, profile.swimPace, profile.imperial]);
  const alsoDone = useMemo(() => [...elsewhere, ...hand], [elsewhere, hand]);
  // The setup doesn't ask about the space game. Today does, once there is a workout for it.
  const offerGame = profile.useSpace == null && !!profile.welcomed && (logs.length > 0 || Object.values(sessions.all).some((s) => s.done));
  const playGame = (useSpace) => setProfile((prev) => ({ ...prev, useSpace }));
  const sportList = {
    today,
    profile,
    hand,
    sessions: {
      ...sessions,
      remove(id) {
        sessions.remove(id);
        showToast("Removed", () => sessions.remove(id, false));
      },
    },
    onMove: (s) => openSchedule({ ...s.workout, session: s.id }, s.day),
    onSchedule: (workout) => openSchedule(workout),
    onPick: (s) => setPicking(s.id),
  };
  // Which recording is a run or a swim of the plan? Both builds ask for it in their own frame.
  const [picking, setPicking] = useState("");
  const picked = picking && Object.values(sessions.days).flat().find((s) => s.id === picking);
  const recordingChoice = picked && (
    <Recordings
      desk={!android}
      s={picked}
      imperial={profile.imperial}
      sessions={sessions}
      onClose={() => setPicking("")}
      onChoose={(activity) => {
        setPicking("");
        sessions.choose(picked.id, String(activity.id));
        showToast(`${activity.name || "Recording"} counts as ${picked.workout.name}`);
      }}
    />
  );
  // Without a connection, only the runs of the plan tell how much somebody runs.
  const recentSports = useMemo(() => {
    const all = [...history, ...onlyHere(sessions.all, profile, history)];
    const of = (sport) => {
      const recent = recentSport(all, sport, today);
      return allSince || recent.minutes ? recent : undefined;
    };
    return { run: of("run"), swim: of("swim") };
  }, [allSince, history, sessions.all, today]);
  // The run that Today suggests without a plan: an easy one, until the runner picks another.
  const [runPick, setRunPick] = useState({ kind: "easy" });
  const runOffer = useMemo(() => {
    const id = offerId("run", runPick.kind, { ...runPick, recent: recentSports.run, paces: profile });
    return { sport: "run", workout: sportWorkout(id, profile), minutes: partsOf(id).minutes };
  }, [runPick, recentSports, profile.runPace, profile.imperial]);
  const loadState = useMemo(
    () => ({
      ...computeLocalLoadState(logs, alsoDone, today, dailyHealth),
      ...recoverySigns(dailyHealth, today),
    }),
    [logs, alsoDone, today,dailyHealth],
  );
  const trafficLight = useMemo(
    () => evaluateReadiness(loadState, recentLogs, tiredToday),
    [loadState, recentLogs, tiredToday],
  );
  const todayPlannedWorkout = useMemo(
    () => (plans[today] ? findWorkout(CALENDAR_LIBRARY, plans[today]) : null),
    [plans, today, CALENDAR_LIBRARY],
  );
  const updateToday = needsUpdate(CALENDAR_LIBRARY, plans[today]);
  const rodeToday = recentLogs.some((l) => l.dateLabel === today);
  const riddenToday = !!todayPlannedWorkout && isDone(todayPlannedWorkout, today, recentLogs);

  const findPlanned = useCallback((id) => findWorkout(CALENDAR_LIBRARY, id), [CALENDAR_LIBRARY]);
  // Runs, swims and rides from elsewhere count in the game too (space/others.mjs).
  const others = useMemo(() => {
    const matched = allSince ? matchSessions(sessions.all, history, { from: allSince, today, profile }) : sessions.all;
    // Only when the app that has it answered, as a ride of the plan has to be compared first.
    return { activities: elsewhere.filter((a) => !a.kept), days: calendarOf(matched, profile, today), waits: (activity) => outside.waits(activity) };
  }, [elsewhere, history, sessions.all, allSince, today, profile.runPace, profile.swimPace, profile.imperial]);
  const spacePlan = useMemo(() => withRuns(planMeta, others.days), [planMeta, others]);
  const space = useSpace({
    ready: archiveReady && spaceOn,
    logs, others, plans, planMeta: spacePlan, today,
    workoutOf: findPlanned,
    onArrival: (stop) => space.met && showToast("Reached " + the(stop)),
    onPaid(paid) {
      if (!space.met) return;
      const sum = (name) => paid.reduce((n, ride) => n + ride[name], 0).toLocaleString("en-US");
      showToast(`${paid.length > 1 ? paid.length + " workouts" : paid[0].name || "Workout"}: +${sum("fuel")} fuel, ${sum("alloy")} alloy, ${sum("crystal")} crystal`);
    },
  });
  const eligibleActivities = useMemo(
    () => [...activities, ...recorded.filter((a) => coros.rides[a.id])].filter(a => !data.rules[a.id]?.exclude && !data.rules[a.id]?.load),
    [activities, recorded, coros.rides, data.rules],
  );
  /** The login that Intervals.icu took */
  const [taken, setTaken] = useState("");
  const icuPlan = useIcuPlan({
    on: !!profile.sendPlan,
    // Never one that is only half typed
    key: taken === intervalsApiKey ? taken : "",
    ready: archiveReady && !activeWorkoutSession && !rpeSummary,
    today,
    plans,
    sessions: sessions.all,
    days: sessions.days,
    find: findPlanned,
    nameOf: title,
    rode: riddenToday,
    profile,
  });
  const planOut = {
    ...icuPlan,
    turn(sendPlan) {
      setProfile((prev) => ({ ...prev, sendPlan }));
      icuPlan.turned(sendPlan);
    },
  };
  const outside = useOutside({
    ready: archiveReady && !recounting && !activeWorkoutSession && !rpeSummary,
    apiKey: intervalsApiKey,
    samplesOf: (a) => (String(a.id).startsWith("import-") ? (a.samples ?? []) : isFromCoros(a) ? (coros.rides[a.id]?.samples ?? []) : null),
    activities: eligibleActivities, logs, plans, rideDays, today, setProfile,
    find: findPlanned,
    onRides(news) {
      setLogs((old) =>
        [...news.map(({ log }) => log), ...old.filter((l) => !news.some(({ log }) => log.id === l.id))].sort((a, b) => b.start - a.start),
      );
      const [{ log, note }] = news;
      showToast(
        news.length > 1
          ? news.length + " rides count for the plan"
          : [`${log.outside} counts as ${title(log)}`, note].filter(Boolean).join(" • "),
      );
    },
    onForget: (log) => setLogs((old) => old.filter((l) => l.id !== log.id)),
    onError: showToast,
  });


  const planReady = archiveReady && catalog.length > 0;
  const hasPlan = !!planMeta && !(planMeta.config?.startDate && planOver(planMeta.config, today));
  const afterRace = !hasPlan && today <= easyAfter(planMeta?.config);
  /** What Today is about: "ride", "run" or "tri" */
  const sport = hasPlan ? sportOfGoal(planMeta.config?.disciplineId) : (profile.sport ?? "ride");
  const last = lastTab(sport, spaceOn);
  const libSport = chosenSport || (sport === "run" ? "run" : "ride");
  const sportTabs = <SportTabs value={libSport} onChange={setLibSport} />;
  const sportShelf = {
    sport: libSport,
    profile,
    recent: recentSports[libSport],
    addTo,
    onCancelAdd: leaveAdd,
    onSchedule: openSchedule,
    onAdd(workout) {
      addSport(addTo || today, workout, swapFor.current);
      if (addTo) leaveAdd();
      else setActiveTab("today");
    },
  };
  const planParts = useMemo(
    () => ({
      plans, planMeta, library: CALENDAR_LIBRARY, levels, experience: profile.experience, rider: coachProfile,
      swapped: replaced?.day === today && !replaced.back ? replaced : null,
    }),
    [plans, planMeta, CALENDAR_LIBRARY, levels, coachProfile, replaced, today],
  );
  // Who runs and swims for the plan isn't away without a ride, also with runs that weren't in it.
  const { runDays, swimDays } = planMeta?.config ?? {};
  const lastDay = [
    rideDays.at(-1),
    ...Object.values(sessions.all).flatMap((s) => (s.by || s.done ? (s.on ?? s.day) : [])),
    ...history.filter(({ type = "" }) => (runDays?.length && /Run$/.test(type)) || (swimDays?.length && /Swim$/.test(type))).map((a) => a.day),
  ].filter(Boolean).sort().at(-1);
  // One question at a time: after a break, first how to come back. And with another FTP
  // the plan changes anyway.
  const away = useMemo(
    () => (planReady && !syncing ? daysAway({ plans, planMeta, lastRide: lastDay, today, others: Object.keys(sessions.days) }) : null),
    [planReady, syncing, plans, planMeta, lastDay, today, sessions.days],
  );
  // The time off that isn't over. A break that the rider rode on after is none.
  const timeOff = planMeta?.timeOff && !planMeta.timeOff.kept && planMeta.timeOff.to >= today ? planMeta.timeOff : null;
  const offToday = !!timeOff && timeOff.from <= today;
  const newFtp = useMemo(
    () => (away || !profile.saved || !archiveReady ? null : ftpAdvice({ logs, profile, levels, today })),
    [away, archiveReady, logs, profile, levels, today],
  );
  const [showChange, setShowChange] = useState(false);
  const planChange = useMemo(
    () =>
      away || offToday || newFtp || !planReady || profile.levelRules !== LEVEL_RULES
        ? null
        : adaptPlan({
            ...planParts,
            today,
            ridden: riddenToday,
            tired: trafficLight.state !== "GREEN",
          }),
    [away, offToday, newFtp, planReady, planParts, profile, today, recentLogs, trafficLight],
  );
  const [showTimeOff, setShowTimeOff] = useState(false);
  const awayNote = away && `${daysBetween(away.from, away.to) + 1} days off`;
  /** Runs and swims go along with a time off, or `others` are the new ones. */
  function savePlan(next, note, others) {
    setPlans(next.plans);
    setPlanMeta(next.planMeta);
    sessions.save(pauseSessions(others ?? sessions.all, others ? undefined : planMeta?.timeOff, next.planMeta.timeOff));
    setShowTimeOff(false);
    if (note) showToast(note);
  }
  function backEarly() {
    const to = addDaysStr(today, -1);
    savePlan(
      to < timeOff.from
        ? withoutTimeOff(plans, planMeta)
        : takeTimeOff({ ...planParts, from: timeOff.from, to, ill: timeOff.ill, instead: true }),
      "Welcome back",
    );
  }
  function keepAfterBreak() {
    const change = adaptPlan({ ...planParts, today, tired: true });
    savePlan({ plans, planMeta: keepGoing(change ? countOn(planMeta, change) : planMeta, away) });
  }
  function changePlan() {
    const next = applyChanges(plans, planMeta, planChange);
    setPlans(next.plans);
    setPlanMeta(next.planMeta);
    setShowChange(false);
    showToast("Plan changed");
  }
  function keepPlan() {
    setPlanMeta(countOn(planMeta, planChange));
    setShowChange(false);
  }
  const swapHint = trafficLight.state !== "GREEN" && !!todayPlannedWorkout?.isKeyStress;
  function applyGeneratedPlan(preview, replaceFuture, soon, runsAndSwims) {
    const { added, ...next } = replacePlan({ ...planParts, soon }, preview, replaceFuture);
    const others = Object.values(runsAndSwims);
    if (!added && !others.length) {
      showToast("These days already have workouts");
      return false;
    }
    savePlan(next, "", replaceSessions(sessions.all, runsAndSwims, preview.from, preview.config.startDate));
    setReplaced(null);
    setPlanEdit("");
    if (planEdit === "edit") {
      showToast("Plan changed");
      return true;
    }
    setMonthly(true);
    openCalendar({ view: "month", day: [...Object.keys(preview.planMap), ...others.map((s) => s.day)].sort()[0] });
    showToast(added + others.length + " workouts added");
    return true;
  }
  const syncRequest = useRef(null);
  useEffect(() => {
    setSyncing(false);
    setSyncMessage("");
    setImportedFtp(null);
    setActivities([]);
    setSince("");
    setWellness(null);
    return () => {
      syncRequest.current?.abort();
      syncRequest.current = null;
    };
  }, [intervalsApiKey]);
  // A saved key is restored once by the vault. Never send a partially typed key.
  useEffect(() => {
    if (provider.restored && intervalsApiKey && !activeWorkoutSession)
      void sync(false);
  }, [provider.restored]);
  // Signed in. During the setup, Welcome.jsx does it.
  useEffect(() => {
    if (provider.icu.joined && profile.welcomed && intervalsApiKey && !activeWorkoutSession) void sync(provider.data.includeProfile !== false);
  }, [provider.icu.joined]);
  // Connected on another device.
  useEffect(() => {
    if (provider.shared && intervalsApiKey && !activeWorkoutSession) void sync(false);
  }, [provider.shared]);
  // Turned on again in Settings, with the key that was kept.
  useEffect(() => {
    if (intervalsOn && intervalsApiKey && provider.saved) void sync(false);
  }, [intervalsOn]);
  // A ride outside ends while Aero waits in the background.
  const synced = useRef(0);
  useEffect(() => {
    if (!intervalsApiKey || !provider.saved || activeWorkoutSession) return;
    const look = () => document.visibilityState === "visible" && Date.now() - synced.current > 15 * 60000 && void sync(false);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  });
  // Open since yesterday: last night's sleep counts for today.
  useEffect(() => {
    if (intervalsApiKey && provider.saved && !activeWorkoutSession) void sync(false);
  }, [today]);
  const refused = useRef(""); // Why the last profile refresh failed.
  async function sync(includeProfile) {
    if (syncRequest.current) return;
    const req = new AbortController();
    syncRequest.current = req;
    synced.current = Date.now();
    setSyncing(true);
    setSyncMessage("");
    const day = dayKey(); // `today` can be older until the next render.
    const from = since || dayKey(-89); // Older activities join there (useOlder.js).
    const [daily, past, athlete] = await Promise.allSettled([
      api("wellness", { key: intervalsApiKey, from: dayKey(-USUAL_DAYS), day }, req.signal),
      api(
        "activities",
        {
          key: intervalsApiKey,
          from,
          day,
        },
        req.signal,
      ),
      includeProfile && api("athlete", { key: intervalsApiKey }, req.signal),
    ]);
    if (req !== syncRequest.current) return;
    syncRequest.current = null;
    if (daily.status === "fulfilled" || past.status === "fulfilled") {
      account.loginWorks(intervalsApiKey);
      setTaken(intervalsApiKey);
    }
    if (daily.status === "fulfilled") {
      setWellness({ ...daily.value, day });
      setSwap(false);
    }
    if (past.status === "fulfilled") {
      setActivities(past.value);
      setSince(from);
    }
    let profileMessage = "";
    if (includeProfile && athlete.status === "fulfilled") {
      const { ftp, ...fields } = athlete.value;
      setImportedFtp(ftp ?? null);
      const { weight, restingHR } = daily.value || {};
      if (typeof weight === "number" && weight >= 20 && weight <= 300)
        fields.weightKg ??= weight;
      if (Number.isInteger(restingHR) && restingHR >= 25 && restingHR <= 160)
        fields.restingHr ??= restingHR;
      if (Object.keys(fields).length) {
        setProfile((prev) => ({
          ...prev,
          ...fields,
          ftp: prev.ftp,
          ...(prev.runRace && { runPace: prev.runPace }), // The runner's own race counts more.
        }));
        profileMessage = "Profile updated, FTP not changed";
      } else profileMessage = "Nothing to update";
      if (ftp) profileMessage = `FTP on Intervals.icu: ${ftp} W`;
    } else if (includeProfile) profileMessage = athlete.reason.message;
    setSyncMessage(
      [
        profileMessage,
        daily.status === "fulfilled"
          ? "Fitness and sleep updated"
          : daily.reason.message,
        past.status === "fulfilled"
          ? "Rides loaded: " + past.value.length
          : past.reason.message,
      ]
        .filter(Boolean)
        .join(" • "),
    );
    setSyncing(false);
    refused.current = athlete.reason?.message.replace(/^Athlete • /, "") || "";
    return includeProfile && athlete.status === "fulfilled" ? athlete.value : null;
  }
  useEffect(() => {
    if (!since) return;
    void pastStore.recent(activities, since, dayKey());
    if (activeWorkoutSession) return;
    let stopped = false;
    void pastStore.fill(intervalsApiKey, () => stopped);
    return () => {
      stopped = true;
    };
  }, [activities, since, !activeWorkoutSession]);
  /** Also looks through the whole history once more. */
  async function importNow(includeProfile) {
    await pastStore.again();
    return sync(includeProfile);
  }
  const [override, setOverride] = useState(null);
  const findWorkouts = (query, ignoreReadiness) =>
    recommend(WORKOUT_LIBRARY, query, loadState, [
      ...recentLogs,
      ...elsewhere.map((a) => ({
        start: Date.parse(a.start),
        rpe: a.rpe,
        ifVal: a.intensity == null ? 0 : a.intensity / 100,
      })),
    ], {
      ignoreReadiness,
      rider: coachProfile,
      levels,
    });
  const coachRec = useMemo(
    () => findWorkouts(pref, override?.pref === pref && override.loadState === loadState),
    [WORKOUT_LIBRARY, pref, loadState, recentLogs, elsewhere, override, coachProfile],
  );
  // As many as the Library lists.
  const matches = useMemo(() => {
    return new Set(coachRec.matches.map((id) => copyOf(findWorkout(WORKOUT_LIBRARY, id)))).size;
  }, [WORKOUT_LIBRARY, coachRec]);
  const primaryWorkout = findWorkout(WORKOUT_LIBRARY, (swap && coachRec.backupId) || coachRec.primaryId);
  const backupWorkout =
    coachRec.backupId && findWorkout(WORKOUT_LIBRARY, swap ? coachRec.primaryId : coachRec.backupId);
  function scheduleOn(key, workout) {
    const before = plans[key];
    setPlans((old) => ({ ...old, [key]: workout.id }));
    showToast("Added to " + shortDay(key), before && (() => setPlans((old) => ({ ...old, [key]: before }))));
  }
  /** Takes a ride out of the plan. */
  function dropRide(key) {
    const id = plans[key];
    const workout = findWorkout(CALENDAR_LIBRARY, id);
    const swapped = replaced;
    if (key === today) setReplaced(null);
    setPlans((old) => ({ ...old, [key]: null }));
    showToast(workout ? "Removed " + title(workout) : "Removed", () => {
      setPlans((old) => (old[key] ? old : { ...old, [key]: id }));
      if (key === today) setReplaced(swapped);
    });
  }
  function movePlan(from, to, workout) {
    const next = movePlanned(plans, planMeta, from, to, workout.id);
    setPlans(next.plans);
    setPlanMeta(next.planMeta);
    showToast("Moved to " + shortDay(to), () => {
      setPlans((old) => ({ ...old, [from]: plans[from], [to]: plans[to] }));
      setPlanMeta(planMeta);
    });
  }
  function moveSession(id, from, to) {
    sessions.move(id, to);
    showToast("Moved to " + shortDay(to), () => sessions.move(id, from));
  }
  /** A run or a swim from the Library, for this day or in the place of another one. */
  function addSport(day, { id, name }, swap) {
    const was = swap && sessions.all[swap];
    const undo = was ? sessions.swap(swap, id) : sessions.add(day, id);
    showToast(was ? "Changed to " + name : "Added to " + shortDay(day), undo);
  }
  /** With another FTP, the rider's levels and the watts of every ride change. The coming
   * rides of the plan follow at once, as the rider has already said yes. */
  function changeFtp(ftp, { ridden = riddenToday, ...more } = {}) {
    const next = { ...profile, ...more, ftp, saved: true };
    setProfile((prev) => ({ ...prev, ...more, ftp, saved: true }));
    if (away || offToday || !planReady || profile.levelRules !== LEVEL_RULES) return;
    const change = adaptPlan({ ...planParts, rider: next, levels: riderLevels(next, { lost }), today, ridden });
    if (change) savePlan(applyChanges(plans, planMeta, change));
  }
  function takeNewFtp() {
    changeFtp(newFtp.ftp, { ftpToMapRatio: rampRatio(logs, profile, newFtp.ftp, today) });
    showToast(`New FTP: ${newFtp.ftp} W`);
  }
  const keepFtp = () => setProfile((prev) => ({ ...prev, ftpKept: today }));
  function adjustCoach(which, value) {
    setPref((previous) => overrideQuery(previous, which, value));
    setSwap(false);
  }
  const libQuery = useMemo(
    () => (libSearch.trim() ? parseQuery(libSearch) : null),
    [libSearch],
  );
  // A favorite stays in the Library, also from the other catalog.
  const libraryRides = useMemo(
    () => {
      if (batch) return batch.rows;
      const available = new Set(WORKOUT_LIBRARY.map(w => w.id));
      const pinned = favorites.filter(id => !available.has(id)).map(id => findWorkout(WORKOUT_LIBRARY,id));
      return [...WORKOUT_LIBRARY, ...pinned.filter(w => w && !w.isTrainerTest)];
    },
    [WORKOUT_LIBRARY, favorites, batch],
  );
  const searchResults = useMemo(
    () =>
      libQuery || libZones.length || ranges.minutes || ranges.level
        ? searchLibrary(libraryRides, libQuery || parseQuery(""), {
            duration: ranges.minutes, zones: libZones, level: ranges.level?.target,
            levels, rider: libQuery ? profile : undefined,
          })
        : libraryRides,
    [libQuery, libZones, ranges.minutes, ranges.level, libraryRides, levels, profile],
  );
  // A search and the suggestions have their best first. Everything else goes up in level.
  const usualSort = batch || libQuery || onlyMatches ? "recommended" : "level";
  const sortedBy = libSort || usualSort;
  const filteredLibrary = useMemo(() => {
    if (alternativeView)
      return alternativesFor(WORKOUT_LIBRARY, alternativeView.anchor, alternativeView.kind);
    const { minutes, ...metrics } = ranges;
    // The suggestions have a length for today, unless the rider looks for another one.
    const ranks = new Map(coachRec.matches.map((id, i) => [libraryId(id), i]));
    const rankOf = (w) => ranks.get(libraryId(w.id));
    const suggested = (w) => (libQuery || minutes ? w : findWorkout(WORKOUT_LIBRARY, coachRec.matches[rankOf(w)]));
    const fromSource = searchResults.filter((w) => !source || w.source === source);
    let list = listed(
      onlyMatches ? fromSource.filter((w) => rankOf(w) != null).map(suggested) : fromSource,
      { favorites, onlyFavorites: libFavOnly, ranges: metrics, copyOf },
    );
    if (sortedBy === "level") list = lowestFirst(list, minutes?.target);
    if (sortedBy === "shortest")
      list = [...list].sort((a, b) => a.durationMin - b.durationMin);
    if (sortedBy === "tss") list = [...list].sort((a, b) => b.tss - a.tss);
    if (sortedBy === "if") list = [...list].sort((a, b) => b.ifVal - a.ifVal);
    if (sortedBy === "recommended" && onlyMatches && !libQuery && !libZones.length && !minutes)
      list.sort(
        (a, b) =>
          Number(b.id === primaryWorkout?.id) -
            Number(a.id === primaryWorkout?.id) ||
          (rankOf(a) ?? Infinity) - (rankOf(b) ?? Infinity),
      );
    if (!batch && sortedBy === "recommended" && !fullCatalog && !onlyMatches && !libQuery && !ranges.level) list = byLevel(list, levels);
    return style?list.filter(w=>styleOf(w)===style):list;
  }, [
    batch,style,searchResults,
    alternativeView,
    WORKOUT_LIBRARY,
    libQuery,
    libZones,
    libFavOnly,
    favorites,
    ranges,
    sortedBy,
    source,
    primaryWorkout,
    coachRec,
    onlyMatches,
    fullCatalog,
    levels,
  ]);
  useEffect(() => setPage(0), [filteredLibrary]);
  function clearFilters(matches = false) {
    setBatch(null);
    setAlternativeView(null);
    setRanges({});
    setStyle("");
    setLibSearch("");
    setLibZones([]);
    setLibFavOnly(false);
    setSource("");
    setOnlyMatches(matches);
    setLibSort("");
  }
  const trainingStatus =
    loadState.lowForm
      ? "Hard training lately"
      : loadState.shortSleep
        ? "Short sleep"
        : recentLogs.length
          ? "Training logged"
          : "Building history";
  const [saving, setSaving] = useState(false);
  const updates = useAndroidUpdates(!archiveReady || !!(activeWorkoutSession || pending || rpeSummary || saving || asking));
  const pendingUnfinished =
    pending?.elapsedSec <
    (pending?.intervals ?? pending?.workout.intervals)?.reduce((n, b) => n + b.durationSec, 0);
  /** A ride as the questions need it. */
  const toSave = (ride) => rideSummary({ ...ride, ftp: ride.ftp ?? profile.ftp });
  const waits = useMemo(() => (pending?.samples?.length ? toSave(pending) : null), [pending, profile.ftp]);
  const pendingCut = useMemo(() => !!waits && !rodeAll(waits), [waits]);
  /** For the calendar, which also shows a ride that waits. */
  const unsavedRide = useMemo(() => {
    if (!waits) return null;
    const { workout, start, elapsedSec: seconds, tss, avgWatts } = waits;
    return { id: "pending", unsaved: true, workoutId: workout.id, name: workout.name, dateLabel: dayKey(0, start), start, seconds, tss, avgWatts };
  }, [waits]);
  const resumePending = () =>
    launch({ workout: pending.workout, scale: pending.intensityPct, resume: pending });
  /** What a ramp test found. */
  function rampOf(summary) {
    if (summary?.ramp) return summary.ramp;
    const found = summary?.workout.isRampTest ? calculateRampTestResult(summary.samples, profile.ftpToMapRatio) : null;
    return found && { ...found, doubt: doubtTest(found, logs, profile, today) };
  }
  const answered = useRef(0); // The ride that the chosen effort and reason are for
  /** Without a summary, the rider left before the start. */
  function finishRide(summary) {
    if (summary && summary.start !== answered.current) {
      answered.current = summary.start;
      setEnjoyment(null);
      setSelectedRpe(USUAL_EFFORT);
      setFailureCause("");
    }
    const test = rampOf(summary);
    setApplyRampFtp(!!test?.sufficientData && !test.doubt);
    setRpeSummary(summary);
  }
  const savePending = () => finishRide(toSave(pending));
  // Aero was closed during a ride, or before the questions were answered. What can still go
  // on waits on Today for the rest of its day.
  useEffect(() => {
    if (!archiveReady || !waits || rpeSummary || activeWorkoutSession) return;
    const over = rodeAll(waits) && (!pendingUnfinished || Date.now() - waits.samples.at(-1)[0] > COME_BACK);
    if (over || dayKey(0, waits.start) < dayKey()) finishRide(waits);
  }, [archiveReady]);
  /** Every ride counts, however short. Closed without the button, it is saved with the
   * answers that are there. Only the FTP of a ramp test needs the button. */
  async function closeRide() {
    if (saving || (await handleSaveRpe(false))) return;
    try {
      setPending(await recordings("get", "pending"));
      setRpeSummary(null);
      setActiveTab("today");
      showToast("Ride not saved yet. It’s on Today.");
    } catch (e) {
      showToast(e.message);
    }
  }
  async function discardPending() {
    if (!(await ask("Discard this ride?", "Discard"))) return;
    await recordings("delete", "pending");
    setPending(null);
  }
  async function discardRide() {
    if (!(await ask("Discard this ride?", "Discard"))) return;
    recordings("delete", "pending")
      .then(() => {
        setPending(null);
        setApplyRampFtp(false);
        setRpeSummary(null);
      })
      .catch((e) => showToast(e.message));
  }
  async function handleSaveRpe(useFtp = applyRampFtp) {
    if (!rpeSummary || saving) return;
    setSaving(true);
    try {
      const {
        samples,
        workout,
        elapsedSec,
        start,
        tss,
        avgWatts,
        ifVal,
        minIntensityPct,
        ergBailoutCount,
        decouplingPct,
        feeling,
      } = rpeSummary;
      const rampResult = rampOf(rpeSummary);
      const id = crypto.randomUUID();
      const log = {
        id,
        workoutId: workout.id,
        name: workout.name,
        dateLabel: dayKey(0, start),
        start,
        tss,
        avgWatts,
        ifVal,
        rpe: selectedRpe,
        seconds: elapsedSec,
        ftp: rpeSummary.ftp,
        minIntensityPct: minIntensityPct ?? 100,
        ergBailoutCount: ergBailoutCount ?? 0,
        decouplingPct: decouplingPct ?? null,
        failureCauseCode: failureCause || null,
        feeling: feeling || null,
      };
      const adaptation = workout.isTrainerTest || workout.isRampTest || avgWatts == null
        ? null
        : evaluatePostRideAdaptation(
            log, workout, profile, samples,
            levelsLost(rideDays, profile.levelsDay, log.dateLabel),
          );
      if (adaptation) {
        log.uncorroboratedHard = adaptation.uncorroboratedHard;
        log.kind = adaptation.zoneKey;
        log.level = adaptation.ridden;
      }
      if (rampResult) {
        log.rampMapWatts = rampResult.mapWatts;
        log.rampCalculatedFtp = rampResult.calculatedFtp;
      }
      await recordings("finish", id, { samples, workout, log });
      if(!workout.isTrainerTest&&!workout.isRampTest) remember(workout,enjoyment??0).catch(() => showToast("Could not save enjoyment"));
      const savedRide = await recordings("get", id).catch(() => null);
      let savedLog = savedRide?.log || log;
      // Before the upload: that can take long, and Aero can be closed while it runs.
      if (rampResult) setRpeSummary((shown) => shown && { ...shown, ramp: rampResult });
      const added = spaceOn && space.bank(savedLog, workout, samples);
      const kept = savedLog;
      setLogs((prev) => [kept, ...prev]);
      if (rampResult?.sufficientData && useFtp) {
        changeFtp(rampResult.calculatedFtp, { ridden: riddenToday || (log.dateLabel === today && log.workoutId === plans[today]) });
      } else if (rampResult?.sufficientData && rampResult.doubt === "rides") {
        setProfile((prev) => ({ ...prev, ftpToMapRatio: learnRatio(prev, prev.ftp, rampResult.mapWatts) }));
      } else if (adaptation) {
        setProfile((prev) => ({
          ...prev,
          progressionLevels: adaptation.updatedLevels,
          levelsFtp: prev.ftp,
          levelsDay: [prev.levelsDay ?? "", log.dateLabel].sort().at(-1),
        }));
      }
      let syncNote = "";
      if (intervalsApiKey && profile.autoUploadIntervals !== false) {
        try {
          const xml = tcx({ ...savedLog, samples });
          const up = await api("upload", {
            key: intervalsApiKey,
            name: savedLog.name,
            rpe: savedLog.rpe,
            tcx: xml,
          });
          savedLog = { ...savedLog, uploaded: true, queued: false };
          await recordings("put", id, { samples, workout, log: savedLog });
          syncNote = up.duplicate
            ? " • Already on Intervals.icu"
            : " • Uploaded to Intervals.icu";
        } catch {
          savedLog = { ...savedLog, queued: true };
          await recordings("put", id, { samples, workout, log: savedLog }).catch(() => {});
          syncNote = android
            ? " • Not uploaded yet. Try again in Profile."
            : " • Not uploaded yet. Try again in Calendar.";
        }
        const sent = savedLog;
        setLogs((prev) => prev.map((l) => (l.id === id ? sent : l)));
      }
      if (spaceOn) setBanked({ log: savedLog, added });
      setPending(null);
      setRpeSummary(null);
      if (android) setActiveTab("today");
      else openCalendar({ view: "rides" });
      setApplyRampFtp(false);
      const fitNote = android ? "" : savedLog.fitFilename ? "" : " • FIT file not saved. Save it from Calendar.";
      const note =
        (rampResult?.sufficientData && useFtp
          ? `New FTP: ${rampResult.calculatedFtp} W`
          : adaptation?.summary || "Ride saved") +
          syncNote +
          fitNote;
      // The screen that shows what the ride paid has the note.
      if (spaceOn) setBanked((shown) => shown && { ...shown, note: note.replace(/^Ride saved( • )?/, "") });
      else showToast(note);
      return true;
    } catch (e) {
      showToast("Save failed • " + e.message);
    } finally {
      setSaving(false);
    }
  }
  const [sending, setSending] = useState("");
  async function deleteRide(log) {
    const question = [
      `Delete “${title(log)}” from ${shortDay(log.dateLabel)}?`,
      "This can’t be undone.",
      account.info().on && "It’s deleted on the account and other devices too.",
      log.fitFilename && "The FIT file stays.",
      log.uploaded && "It stays on Intervals.icu.",
    ];
    if (!(await ask(question.filter(Boolean).join("\n\n"), "Delete"))) return;
    try {
      await recordings("delete", log.id);
      setLogs((old) => old.filter((l) => l.id !== log.id));
      // The levels are counted again without it (useLevels.js).
      const others = logs.some((l) => l.id !== log.id);
      setProfile((prev) => ({ ...prev, ...(others ? { levelRules: undefined } : recountLevels(prev, [])) }));
      showToast("Ride deleted");
    } catch (e) {
      showToast("Could not delete the ride • " + e.message);
    }
  }
  async function exportRide(log, upload, format = "tcx") {
    if (upload && !intervalsApiKey) {
      openAccount();
      showToast("Connect Intervals.icu first");
      return;
    }
    setSending(log.id);
    let ride;
    const change = async (patch) => {
      const updated = { ...log, ...patch };
      await recordings("put", log.id, { ...ride, log: updated });
      setLogs((old) => old.map((l) => (l.id === log.id ? updated : l)));
    };
    try {
      if (format === "fit") {
        const data = await api("fit", { id: log.id });
        await download(
          Uint8Array.from(atob(data.fit), (c) => c.charCodeAt(0)),
          data.filename || "aero-" + log.start + ".fit",
        );
        if (data.fitDir) showToast("FIT ready • Folder: " + data.fitDir);
        return;
      }
      ride = await recordings("get", log.id);
      if (!ride) throw Error("This ride was deleted");
      if (format === "erg") {
        const csv = ergReport(ride.samples);
        if (csv.trimEnd().includes("\n")) await download(csv, "Aero-ERG-" + log.start + ".csv");
        else showToast("No ERG or PowerMatch data in this ride");
        return;
      }
      if (format === "sensors") {
        await download(sensorCsv(ride.samples), "Aero-sensors-" + log.start + ".csv");
        return;
      }
      const xml = tcx({ ...log, samples: ride.samples });
      if (upload) {
        const data = await api("upload", {
          key: intervalsApiKey,
          name: log.name,
          rpe: log.rpe,
          tcx: xml,
        });
        await change({ uploaded: true, queued: false });
        showToast(
          data.duplicate
            ? "Already on Intervals.icu"
            : "Uploaded to Intervals.icu",
        );
      } else await download(xml, "aero-" + log.start + ".tcx");
    } catch (e) {
      if (upload && ride) await change({ queued: true }).catch(() => {});
      showToast(e.message);
    } finally {
      setSending("");
    }
  }
  async function uploadUnsyncedRides() {
    if (!intervalsApiKey) {
      openAccount();
      showToast("Connect Intervals.icu first");
      return;
    }
    const pendingList = logs.filter((l) => !l.uploaded);
    if (!pendingList.length) {
      showToast("All rides are uploaded");
      return;
    }
    for (const item of pendingList) {
      await exportRide(item, true);
    }
  }

  const filterCount =
    Object.keys(ranges).length +
    libZones.length +
    [source !== "Local" && source, libFavOnly, onlyMatches, libSort, style].filter(Boolean).length;
  /** What both Libraries have for custom workouts and the filters. */
  const shelf = {
    ownOnly: source === "Local",
    setOwnOnly(on) {
      setAlternativeView(null);
      setBatch(null);
      setSource(on ? "Local" : "");
    },
    clear() {
      clearFilters();
      if (source === "Local") setSource("Local");
    },
    openAt,
    onMake: makeWorkout,
  };
  const workoutPage = making && (
    <WorkoutPage desk={!android} {...making} ftp={profile.ftp} onSave={saveWorkout} onLeave={leaveMaking} />
  );

  /** Another ride for today. A plan keeps it, and what it had can come back. */
  function rideToday(workout) {
    if (!todayPlannedWorkout) return setChosen({ day: today, id: workout.id });
    const before = replaced?.day === today ? replaced : { id: plans[today] };
    if (before.id !== workout.id) {
      setReplaced({ ...before, day: today });
      setPlans((old) => ({ ...old, [today]: workout.id }));
      return;
    }
    // The hard ride that had moved is for today again.
    const undone = undoMove(plans, planMeta, before.back, today);
    if (undone) savePlan(undone);
    else setPlans((old) => ({ ...old, [today]: workout.id }));
    setReplaced(null);
  }
  /** An easy ride for a rider who isn't ready for this one, as long as it, and what
   * becomes of the hard ride. */
  function easyDay(workout, worn = trafficLight.state === "RED") {
    const [recovery, endurance] = fullCatalog ? ["w-z1-rec-30", "w-z2-flush-45"] : ["aero-pluto", "aero-voyager"];
    const easy = findWorkout(
      CALENDAR_LIBRARY,
      worn || workout.durationMin <= 30
        ? recovery
        : `${workout.durationMin < 45 ? recovery : endurance}@${workout.durationMin}`,
    );
    const move =
      easy && workout.id === plans[today] && !riddenToday
        ? moveHard({ ...planParts, today, easy })
        : null;
    return {
      easy,
      moves: !!move,
      label: !move
        ? "Ride easy instead"
        : move.moves.length === 1
          ? `Ride easy, move this to ${onDay(move.moves[0].day, { weekday: "long" })}`
          : `Ride easy, move ${move.moves.length} rides later`,
      run() {
        if (!move) return rideToday(easy);
        setReplaced({ day: today, id: plans[today], back: move.back });
        const days = move.moves.map(({ day }) => onDay(day, { weekday: "long" })).join(" and ");
        savePlan(move, `${move.test ? "Test" : move.moves.length > 1 ? "Hard rides" : "Hard ride"} moved to ${days}`);
      },
    };
  }
  /** The ride of today in both apps: from the plan, the rider's choice, or a suggestion. */
  function rideOfToday() {
    const find = (id) => findWorkout(CALENDAR_LIBRARY, id);
    const planned = todayPlannedWorkout;
    const own = !planned && chosen?.day === today && find(chosen.id);
    // Another ride on the same day doesn't undo the planned one.
    const rides = recentLogs.filter((l) => l.dateLabel === today);
    const longest = (list) => list.reduce((most, l) => (!most || l.seconds > most.seconds ? l : most), undefined);
    const ridden = longest(rides.filter((l) => l.workoutId === (planned || own || {}).id)) ?? longest(rides);
    const coming = Object.keys(plans)
      .filter((key) => key > today && planMeta?.dayMeta?.[key] && find(plans[key]))
      .sort()[0];
    // Nobody gets a ride for today who trains for a run, and has none in the plan.
    const rest =
      !planned && !own && !ridden && rideAnyway !== today && (sport === "run" || (hasPlan && planMeta.config?.startDate <= today));
    const fixed = planned || own || (ridden && find(ridden.workoutId));
    const workout = rest ? null : fixed || primaryWorkout;
    const done = !!workout && ridden?.workoutId === workout.id;
    const short = done && brokenOff(ridden, workout);
    const others = sessions.days[today] ?? [];
    const ran = sport === "run" && history.some((a) => a.day === today && sportKind(a) === "run");
    // A runner without a plan gets a run, as a cyclist gets a ride, until there was one.
    const offered = rest && !hasPlan && !afterRace && sport === "run" && !others.length && !ran && { ...runOffer, offered: true, day: today };
    const first = others.find((s) => s.sport === "run");
    // For a runner, the run goes before a ride.
    const main = (rest && (first ?? others[0] ?? offered)) || (sport === "run" && first) || null;
    const later = nextSession(sessions.days, today);
    const inWeek = (meta) =>
      meta?.phase && planMeta?.config.startDate <= today &&
      (meta.phase === AFTERWARDS ? "After the race" : `${meta.weekRole === "Deload" ? "Easy week" : meta.phase}, week ${meta.week} of ${planMeta.config.totalWeeks}`);
    const { state, brief } = trafficLight;
    const relief = workout && state !== "GREEN" ? easyDay(workout) : null;
    const easy = relief?.easy;
    function options() {
      if (!workout) return [];
      const pick = (kind, good) => {
        const list = alternativesFor(WORKOUT_LIBRARY, workout, kind);
        return list.find(good) || list[0];
      };
      // Rebuild the same family for a shorter slot.
      function shorter() {
        const minutes = Math.floor(workout.durationMin / 20) * 15;
        return workout.least && minutes >= workout.least ? fitWorkout(workout, minutes) : null;
      }
      const seen = new Set([workout.id, replaced?.day === today && replaced.id]);
      const test = workout.isRampTest;
      return [
        state !== "GREEN" && (planned || !coachRec.recovery) && [`Easier. ${brief}.`, easy],
        !test && [
          "Easier",
          pick("Easier", (w) => w.level <= workout.level - 1 && Math.abs(w.durationMin - workout.durationMin) <= 5),
        ],
        !test && ["Shorter", shorter() ?? pick("Shorter", (w) => w.durationMin <= workout.durationMin * 0.75)],
      ].filter((row) => row && row[1] && !seen.has(row[1].id) && seen.add(row[1].id));
    }
    // Another choice doesn't change what fits the plan.
    const inPlan = planned && ((replaced?.day === today && find(replaced.id)) || planned);
    const alternates =
      !planned || done
        ? []
        : [inPlan, ...alternatesFor(WORKOUT_LIBRARY, inPlan)]
            .filter((w) => w.id !== workout.id)
            .map((w) => [w === inPlan ? "Planned" : (w.brief ?? KINDS[kindOf(w)] ?? "Recovery"), w])
            .slice(0, 2);
    const hint = done
      ? null
      : planned
        ? swapHint && easy && { text: brief + ".", label: relief.label, run: relief.run }
        : !own && coachRec.reason
          ? {
              text: coachRec.reason,
              label: coachRec.recovery ? "Ride hard anyway" : "Ride easy instead",
              run: () => setOverride(coachRec.recovery ? { pref, loadState } : null),
            }
          : null;
    const scale = workout?.id === primaryWorkout?.id && !planned ? coachRec.intensityScale : 100;
    return {
      workout,
      suggested: !rest && !fixed,
      rest,
      main, // The run of today, if there is no ride or the athlete is a runner
      mainKicker: main && (inWeek(main) || (main.offered ? "Suggested" : main.own ? (main.done || main.by ? "" : "Chosen") : "Planned")),
      noPlan: rest && !hasPlan && !afterRace && !main,
      ran,
      sport,
      kicker: short
        ? `${ridden.seconds < 60 ? timeOf(ridden.seconds).join(" ") : Math.round(ridden.seconds / 60)} of ${workout.durationMin} min done`
        : done
          ? "Done today"
        : rest
          ? offToday ? "Paused" : ""
          : (planned && inWeek(planMeta?.dayMeta?.[today])) || (planned ? "Planned" : own ? "Chosen" : "Suggested"),
      planned: !!planned,
      original: planned && replaced?.day === today && replaced.id !== plans[today] && find(replaced.id),
      done,
      short,
      options,
      alternates,
      hint,
      event: rest && hasPlan && planMeta.config?.eventDate === today,
      update: rest && updateToday,
      next:
        !rest || main || !(hasPlan || afterRace) || !(coming || later)
          ? null
          : coming && !(later?.day < coming)
            ? { key: coming, workout: find(plans[coming]), name: title(find(plans[coming])) }
            : { key: later.day, workout: later.workout, name: later.workout.name },
      scale,
      onStart: () => launch({ workout, scale }),
      onUse: (w) => (swapHint && w.id === easy?.id ? relief.run() : rideToday(w)),
      onLibrary: () => chooseFor(today, "today", { sport: "ride" }),
      onSports: (sport, s) => chooseFor(today, "today", { sport, swap: s?.id }),
      runPick: { ...runPick, minutes: runOffer.minutes },
      onRunPick: setRunPick,
      onMove: () => openSchedule(workout, today),
      onSkip: () => dropRide(today),
      onSchedule: () => openSchedule(workout),
    };
  }
  /** The rest of the desktop's Today. */
  function deskToday() {
    const find = (id) => findWorkout(CALENDAR_LIBRARY, id);
    const planned = todayPlannedWorkout;
    const action = (label, run, main) => (
      <button type="button" className={"btn" + (main ? " main" : "")} onClick={run}>
        {label}
      </button>
    );
    const ride = rideOfToday();
    return {
      ...ride,
      today,
      ftp: profile.ftp,
      plex: hw.desktop.config?.plexEnabled === false ? null : !!hw.desktop.config?.autoOpen,
      onPlex: (autoOpen) => hw.configure({ autoOpen }),
      week: weekOf(today).map((key) => {
        const w = find(plans[key]);
        const day = { key, plan: w, rides: logs.filter((l) => l.dateLabel === key), external: elsewhere.filter((a) => a.day === key) };
        const { plan, ridden, done } = dayShows(day, today);
        return {
          key,
          workout: plan,
          name: ridden && title({ ...ridden, name: nameOf(ridden) }),
          seconds: (plan && done ? day.rides.reduce((n, l) => n + (isDone(plan, key, [l]) ? l.seconds : 0), 0) : 0) || (plan ? plan.durationMin * 60 : ridden?.seconds > 0 ? ridden.seconds : null),
          done,
          off: !!timeOff && key >= timeOff.from && key <= timeOff.to,
          update: needsUpdate(CALENDAR_LIBRARY, plans[key]),
          sports: sessions.days[key] ?? [],
        };
      }),
      sports: { list: sessions.days[today] ?? [], ...sportList },
      hasPlan,
      runNow: ride.main?.offered
        ? ["easy", "threshold", "fast"].map((kind) => {
            const workout = sportWorkout(offerId("run", kind, { recent: recentSports.run, paces: profile }), profile);
            return [aimOf("run", workout.main, profile), workout];
          })
        : [],
      onRunNow: ({ kind }) => setRunPick({ kind }),
      trainNow:
        planned || ride.rest || ride.done
          ? []
          : trainNow(WORKOUT_LIBRARY, { levels, rider: profile, day: today, first: primaryWorkout }),
      // The suggestion is no choice of the rider, so what Aero says about it comes back too.
      onTrainNow: (w) => (w.id === primaryWorkout?.id ? setChosen(null) : rideToday(w)),
      notices: (
        <>
          {pending && (
            <Notice
              actions={
                <>
                  {pendingUnfinished && action("Resume paused", resumePending, pendingCut)}
                  {action("Save ride", savePending, !pendingUnfinished || !pendingCut)}
                  {action("Discard", discardPending)}
                </>
              }
            >
              <b>{pendingUnfinished && pendingCut ? "Unfinished ride" : "Unsaved ride"}</b> · {title(pending.workout)}, {formatTime(pending.samples.length)}
            </Notice>
          )}
          {!profile.saved && !planned?.isRampTest && (sport !== "run" || planned) && (
            <Notice
              actions={
                <>
                  {action("Ramp test", startRampTest, true)}
                  {action(`Keep ${profile.ftp} W`, () => setProfile((prev) => ({ ...prev, saved: true })))}
                </>
              }
            >
              <b>FTP</b> · {profile.ftp} W, estimated
            </Notice>
          )}
          {away && (
            <Notice
              actions={
                <>
                  {action("Show", () => setShowTimeOff(true), true)}
                  {action("Keep as is", keepAfterBreak)}
                </>
              }
            >
              <b>Adjust plan after the break?</b> · {awayNote}
            </Notice>
          )}
          {offToday && (
            <Notice actions={action("Resume", backEarly)}>
              <b>Plan paused</b> · Until {shortDay(timeOff.to)}
            </Notice>
          )}
          {planChange && (
            <Notice
              actions={
                <>
                  {action("Show", () => setShowChange(true), true)}
                  {action("Keep as is", keepPlan)}
                </>
              }
            >
              <b>{planQuestion(planChange).ask}</b> · {planQuestion(planChange).note}
            </Notice>
          )}
          {newFtp && (
            <Notice
              actions={
                <>
                  {action(`Use ${newFtp.ftp} W`, takeNewFtp, true)}
                  {action(`Keep ${profile.ftp} W`, keepFtp)}
                </>
              }
            >
              <b>{newFtp.up ? "Raise" : "Lower"} FTP?</b> · {ftpReason(newFtp)}
            </Notice>
          )}
          {offerGame && (
            <Notice
              actions={
                <>
                  {action("Turn on", () => playGame(true), true)}
                  {action("No thanks", () => playGame(false))}
                </>
              }
            >
              <b>Space game</b> · Every workout builds and flies a ship
            </Notice>
          )}
        </>
      ),
      onRideAnyway: () => setRideAnyway(today),
      onPlan: () => setActiveTab("planner"),
    };
  }

  if (activeWorkoutSession) {
    return (
      <>
        <WorkoutHUD
          workout={activeWorkoutSession.workout}
          initialScale={activeWorkoutSession.scale}
          sessionFtp={activeWorkoutSession.ftp}
          feeling={activeWorkoutSession.feeling}
          profile={profile}
          hw={hw}
          resume={activeWorkoutSession.resume}
          setProfile={setProfile}
          onFinish={(summary) => {
            setActiveWorkoutSession(null);
            setPending(null);
            finishRide(summary);
          }}
          showToast={showToast}
        />
        {message("desk toast")}
      </>
    );
  }

  const shared = (
    <>
      {asking && (
        <StartSurvey
          session={asking}
          ftp={profile.ftp}
          coach={aiOn && provider.ready && provider}
          suggest={(query) => {
            const { primaryId } = findWorkouts(query);
            return findWorkout(WORKOUT_LIBRARY, primaryId);
          }}
          relief={(feeling) =>
            asking.workout.isKeyStress && easyDay(asking.workout, feeling === "exhausted" || trafficLight.state === "RED")
          }
          // The FTP of a ramp test belongs to that test only.
          onStart={(feeling, changes) =>
            launch({ ...asking, ...(changes?.workout && { ftp: undefined }), ...changes, feeling })
          }
          onClose={() => setAsking(null)}
        />
      )}
      {archiveReady && !profile.welcomed && !pending && !rpeSummary && (
        <Welcome
          p={provider}
          profile={profile}
          newRider={newRider}
          onClose={riders.now ? switchRider : undefined}
          setProfile={setProfile}
          syncing={syncing}
          connect={async () => ((await sync(true)) ? "" : refused.current || "Could not connect. Try again.")}
          importedFtp={importedFtp}
          onDone={(toPlan) => {
            setProfile((prev) => ({
              ...prev,
              useIntervals: prev.useIntervals !== false,
              useAi: prev.useAi !== false,
              welcomed: true,
            }));
            if (toPlan) setActiveTab("planner");
          }}
        />
      )}
      {/* The first start and a ride go first, and whoever connects a trainer can do that. */}
      {spaceOn && archiveReady && profile.welcomed && !pending && !rpeSummary && !banked && !asking &&
        (reading || (!space.met && activeTab !== "devices")) && (
          <Guide
            space={space}
            week={weekState(space.book, plans, spacePlan, today)}
            onDone={(toShip) => {
              setReading(false);
              if (!space.met) space.meet();
              if (toShip) setActiveTab("ship");
            }}
          />
        )}
      <Question />
      {message("toast")}
    </>
  );
  const ship = spaceOn && activeTab === "ship" && (
    <Ship
      space={space}
      logs={logs}
      plans={plans}
      planMeta={spacePlan}
      today={today}
      workoutOf={(id) => findWorkout(CALENDAR_LIBRARY, id)}
      onGuide={() => setReading(true)}
      notify={showToast}
    />
  );
  const changeScreen = showChange && planChange && (
    <PlanChange
      desk={!android}
      change={planChange}
      levels={levels}
      onApply={changePlan}
      onKeep={keepPlan}
      onClose={() => setShowChange(false)}
    />
  );
  const lastRide = logs.map((l) => l.dateLabel).filter((day) => day <= today).sort().at(-1);
  const planPage = (
    <PlanPage
      desk={!android}
      editing={planEdit}
      setEditing={setPlanEdit}
      onLeave={planEdit || android ? goUp : undefined}
      today={today}
      rode={rodeToday}
      openDay={(day) => {
        setMonthly(true);
        openCalendar({ day, view: "month" });
      }}
      profile={profile}
      historyAbility={ability}
      setProfile={setProfile}
      library={WORKOUT_LIBRARY}
      calendar={CALENDAR_LIBRARY}
      plans={plans}
      pullingIcu={syncing}
      importedFtp={importedFtp}
      onApplyPlan={applyGeneratedPlan}
      activePlanMeta={planMeta}
      lost={lost}
      recent={recentMinutes(logs, elsewhere, today)}
      longest={longestRide(logs, elsewhere, today)}
      sports={recentSports}
      sessions={sessions.all}
      sessionDays={sessions.days}
      timeOff={timeOff}
      onTimeOff={() => setShowTimeOff(true)}
      planOut={intervalsApiKey && planOut}
      onConnect={openAccount}
    />
  );
  const timeOffScreen = showTimeOff && planMeta?.dayMeta && (
    <TimeOff
      desk={!android}
      away={away}
      current={timeOff}
      // Not before a ride of the plan that is done.
      first={[lastRide ? addDaysStr(lastRide, 1) : "", planMeta.config?.startDate ?? "", addDaysStr(today, -28)].sort().at(-1)}
      today={today}
      plan={planParts}
      sessions={sessions.all}
      onApply={(next) => savePlan(next, away || timeOff ? "Plan changed" : "Plan paused")}
      onRemove={offToday ? backEarly : () => savePlan(withoutTimeOff(plans, planMeta), "Plan is back")}
      onKeep={keepAfterBreak}
      onClose={() => setShowTimeOff(false)}
    />
  );
  const progress = (
    <Progress
      desk={!android}
      logs={logs}
      library={CALENDAR_LIBRARY}
      profile={profile}
      levels={levels}
      lost={lost}
      today={today}
      elsewhere={alsoDone}
      intervalsKey={intervalsApiKey}
    />
  );
  const bankedScreen = banked && (
    <RideBanked
      expedition={expedition(space.book, plans, spacePlan, today)}
      {...banked}
      week={weekState(space.book, plans, spacePlan, today)}
      book={space.book}
      logs={logs}
      workoutOf={(id) => findWorkout(CALENDAR_LIBRARY, id)}
      onClose={() => setBanked(null)}
      onDetails={() => {
        setBanked(null);
        setOpenRide(banked.log.id);
      }}
      onShip={() => {
        setBanked(null);
        setActiveTab("ship");
      }}
    />
  );
  if (!android) {
    const issue = readiness(hardware);
    const connected = { connected: connectedSensorCount, issue, open: setActiveTab };
    const canUpload = !!intervalsApiKey;
    const fitness =
      canUpload &&
      [
        Number.isFinite(loadState.ctl) && "Fitness " + loadState.ctl,
        Number.isFinite(loadState.atl) && "Fatigue " + loadState.atl,
        Number.isFinite(loadState.tsb) && "Form " + (loadState.tsb > 0 ? "+" : "") + loadState.tsb,
        Number.isFinite(loadState.hrv) && `HRV ${loadState.hrv} ms`,
        Number.isFinite(loadState.rhr) && `Resting HR ${loadState.rhr}`,
        Number.isFinite(loadState.sleepHrs) && `Sleep ${loadState.sleepHrs} h`,
      ]
        .filter(Boolean)
        .join(" · ");
    const byItself = update.automatic && hw.desktop.config.autoUpdate !== false;
    return (
      <div className="desk app">
        {manager}
        <SideMenu
          active={activeTab}
          name={profile.name}
          onSwitch={riders.list.length > 1 && !rpeSummary && !saving ? switchRider : undefined}
          onSelect={(id) => {
            setSettingsAt("");
            setCalendarAt(null);
            openTab(id);
          }}
        >
          {update.canInstall && (update.ready || (update.latest && (!byItself || update.error || update.asked))) && (
            <button
              type="button"
              className="btn go"
              disabled={update.restarting || update.percent != null || !!rpeSummary || saving}
              onClick={applyUpdate}
            >
              {update.restarting
                ? "Restarting…"
                : update.ready
                  ? "Restart to update"
                  : update.percent != null
                    ? `Downloading ${update.percent}%`
                    : "Update to " + update.latest.replace(/^v/, "")}
            </button>
          )}
        </SideMenu>
        <main data-pad-content data-page={activeTab}>
          {activeTab === "today" && <DeskToday {...connected} {...deskToday()} onDayOpen={(day) => openCalendar({ day, view: "month" })} />}
          {activeTab === "library" && workoutPage}
          {activeTab === "library" && !making && libSport !== "ride" && <SportLibrary key={libSport} desk tabs={sportTabs} {...connected} {...sportShelf} />}
          {activeTab === "library" && !making && libSport === "ride" && (
            <DeskLibrary
              tabs={sportTabs}
              {...connected}
              {...shelf}
              onAccount={() => openSettings("account")}
              rider={profile}
              onRename={(id, name) => setProfile((old) => ({ ...old, workoutNames: rename(old.workoutNames, id, name) }))}
              list={filteredLibrary}
              batch={batch}
              onBuild={composeBatch}
              onCloseBatch={() => clearFilters()}
              ftp={profile.ftp}
              fullCatalog={fullCatalog}
              search={libSearch}
              setSearch={setLibSearch}
              reading={libQuery ? describeQuery(libQuery) : ""}
              filters={{
                ranges, setRanges,
                zones: libZones, setZones: setLibZones,
                sort: sortedBy, sortSet: !!libSort, setSort: (sort) => setLibSort(sort === usualSort ? "" : sort),
                source, setSource,
                style, setStyle,
                favorites: libFavOnly, setFavorites: setLibFavOnly,
                matches: onlyMatches, setMatches: setOnlyMatches,
                clear: shelf.clear,
              }}
              filterCount={filterCount}
              alternatives={alternativeView}
              onAlternatives={findAlternatives}
              onCloseAlternatives={() => setAlternativeView(null)}
              favorites={favorites}
              setFavorites={setFavorites}
              message={customMessage}
              problem={catalogError}
              importing={importing}
              onFiles={importFiles}
              onRemove={(id) => importFiles([], id)}
              addTo={addTo}
              onAdd={(workout) => {
                if (addTo === today && todayPlannedWorkout) rideToday(workout);
                else scheduleOn(addTo, workout);
                leaveAdd();
              }}
              onCancelAdd={leaveAdd}
              onRide={(workout) => {if(!workout.isTrainerTest&&!workout.isRampTest)remember(workout, .5).catch(() => {});launch({ workout, scale: 100 })}}
              onSchedule={openSchedule}
            />
          )}
          {activeTab === "calendar" && (
            <DeskCalendar
              sports={sportList}
              at={calendarAt}
              today={today}
              ftp={profile.ftp}
              imperial={profile.imperial}
              plans={plans}
              planMeta={planMeta}
              logs={logs}
              unsaved={unsavedRide}
              onSave={savePending}
              activities={history}
              since={past.since || (intervalsApiKey ? "" : FIRST)}
              outside={outside}
              library={CALENDAR_LIBRARY}
              fitness={fitness}
              onStart={(workout) => launch({ workout, scale: 100 })}
              onChoose={(key) => {
                chooseFor(key, "calendar", { sport: sessions.days[key] ? "ride" : "" });
              }}
              onMove={openSchedule}
              onRemove={dropRide}
              timeOff={timeOff}
              hasPlan={hasPlan}
              exportRide={exportRide}
              sending={sending}
              uploads={intervalsOn}
              onUploadAll={uploadUnsyncedRides}
              openRide={openRide}
              setOpenRide={setOpenRide}
              onDelete={deleteRide}
            />
          )}
          {activeTab === "progress" && progress}
          {activeTab === "planner" && planPage}
          {ship}
          {activeTab === "devices" && <DeskDevices hw={hw} imperial={profile.imperial} />}
          {activeTab === "settings" && (
            <DeskSettings
              riders={riders}
              at={settingsAt}
              hw={hw}
              p={provider}
              profile={profile}
              setProfile={setProfile}
              route={hardware.route}
              fitDir={hardware.fitDir}
              notify={showToast}
              intervalsOn={intervalsOn}
              aiOn={aiOn}
              onSwitch={switchConnection}
              sync={importNow}
              syncing={syncing}
              syncMessage={syncMessage}
              fitness={fitness}
              importedFtp={importedFtp}
              intervals={canUpload}
              planOut={planOut}
              coros={coros}
              onImport={() => sync(true)}
              onRampTest={startRampTest}
              version={version}
              update={update}
              onCheck={() => window.aero.checkUpdates()}
              onUpdate={applyUpdate}
              locked={!!rpeSummary || saving}
            />
          )}
        </main>
        {recordingChoice}
        {scheduleModalWorkout && (
          <ScheduleDialog
            workout={scheduleModalWorkout}
            from={moveFrom}
            today={today}
            plans={scheduleModalWorkout.sport ? {} : plans}
            library={CALENDAR_LIBRARY}
            onClose={() => setScheduleModalWorkout(null)}
            onAdd={(key) => {
              if (scheduleModalWorkout.session) moveSession(scheduleModalWorkout.session, moveFrom, key);
              else if (moveFrom) movePlan(moveFrom, key, scheduleModalWorkout);
              else if (scheduleModalWorkout.sport) addSport(key, scheduleModalWorkout);
              else scheduleOn(key, scheduleModalWorkout);
              setScheduleModalWorkout(null);
            }}
          />
        )}
        {rpeSummary && (
          <RideCompleteDialog
            ride={rpeSummary}
            ramp={rampOf(rpeSummary)}
            applyFtp={applyRampFtp}
            setApplyFtp={setApplyRampFtp}
            effort={selectedRpe}
            ratings={ratings} enjoyment={enjoyment} setEnjoyment={setEnjoyment} setEffort={setSelectedRpe}
            cause={failureCause}
            setCause={setFailureCause}
            saving={saving}
            uploads={canUpload && profile.autoUploadIntervals !== false}
            onSave={() => handleSaveRpe()}
            onDiscard={discardRide}
            onClose={closeRide}
          />
        )}
        {bankedScreen}
        {changeScreen}
      {timeOffScreen}
        {shared}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex flex-col md:flex-row selection:bg-[#1c67e3]">

      {manager}
      <main className="app-main">
          {ship}
          {!ship && <AppBar
            active={activeTab}
            last={last}
            inside={
              making
                ? PAGE_TITLE[making.how]
                : activeTab === "planner" && { edit: "Edit plan", new: "Replace plan", again: "New plan" }[planEdit]
            }
            profile={profile}
            ready={!readiness(hardware)}
            status={
              readiness(hardware)
                ? connectedSensorCount
                  ? connectedSensorCount + " connected"
                  : sport === "run" && activeTab !== "library" && !(activeTab === "today" && plans[today]) ? "" // Nobody runs with a trainer.
                  : "Connect"
                : modes[hardware.route.mode] + " • Ready"
            }
            onSelect={openTab}
            onUp={pressBack}
          />}
        {!ship && <div
          key={activeTab}
          data-pad-content
          data-page={activeTab}
          className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6"
        >
          {updates?.visible && activeTab === "today" && (
            <div className="menu-rows">
              <button type="button" className="menu-row" onClick={() => openTab("settings")}>
                <span className="menu-text"><span className="menu-label">Aero {updates.offer.tag} available</span>
                <span className="menu-note">Review update in Settings</span></span>
              </button>
              <button type="button" className="menu-row" onClick={updates.hide}>Later</button>
            </div>
          )}
          {pending && (
            <InterruptedRide
              ride={pending}
              resumes={pendingUnfinished}
              cut={pendingCut}
              onResume={resumePending}
              onSave={savePending}
              onDiscard={discardPending}
            />
          )}
          {activeTab === "today" && (
            <MobileToday
              sports={{ list: sessions.days[today] ?? [], ...sportList }}
              ride={rideOfToday()}
              coach={coachRec}
              matches={matches}
              suggestion={primaryWorkout}
              backup={backupWorkout}
              profile={profile}
              mode={modes[hardware.route.mode]}
              onSwap={() => setSwap(!swap)}
              onMatches={() => {
                clearFilters(true);
                setActiveTab("library");
              }}
              onAlternatives={findAlternatives}
              onOverride={() => {
                setOverride(coachRec.recovery ? { pref, loadState } : null);
                setSwap(false);
              }}
              time={timeChip}
              focus={vibeChip}
              onAdjust={adjustCoach}
              load={intervalsOn && loadState}
              light={trafficLight}
              hasPlan={hasPlan}
              onPlan={() => openTab("planner")}
              offerIntervals={intervalsOn && !intervalsApiKey && !coros.signed}
              onConnect={openAccount}
              findFtp={!profile.saved && !todayPlannedWorkout?.isRampTest && (sport !== "run" || !!todayPlannedWorkout)}
              onRampTest={startRampTest}
              onKeepFtp={() => setProfile((prev) => ({ ...prev, saved: true }))}
              away={awayNote}
              onShowAway={() => setShowTimeOff(true)}
              onKeepAway={keepAfterBreak}
              offUntil={offToday && shortDay(timeOff.to)}
              onBack={backEarly}
              change={planChange && planQuestion(planChange)}
              onShowChange={() => setShowChange(true)}
              onKeepPlan={keepPlan}
              newFtp={newFtp}
              onNewFtp={takeNewFtp}
              onKeepOldFtp={keepFtp}
              offerGame={offerGame}
              onGame={playGame}
            />
          )}
          {activeTab === "planner" && planPage}

          {activeTab === "library" && workoutPage}
          {activeTab === "library" && !making && sportTabs}
          {activeTab === "library" && !making && libSport !== "ride" && <SportLibrary key={libSport} {...sportShelf} />}
          {activeTab === "library" && !making && libSport === "ride" && (
            <MobileLibrary
              {...shelf}
              onAccount={() => setSheet("account")}
              list={filteredLibrary}
              batch={batch}
              onBuild={composeBatch}
              onCloseBatch={() => clearFilters()}
              shown={page * 12 + 12}
              fullCatalog={fullCatalog}
              onMore={() => setPage((p) => p + 1)}
              search={libSearch}
              setSearch={setLibSearch}
              summary={libQuery ? describeQuery(libQuery) : ""}
              message={customMessage}
              problem={catalogError}
              filters={{
                ranges, setRanges,
                zones: libZones, setZones: setLibZones,
                sort: sortedBy, sortSet: !!libSort, setSort: (sort) => setLibSort(sort === usualSort ? "" : sort),
                source, setSource,
                style, setStyle,
                favorites: libFavOnly, setFavorites: setLibFavOnly,
                matches: onlyMatches, setMatches: setOnlyMatches,
                clear: shelf.clear,
              }}
              filterCount={filterCount}
              alternatives={alternativeView}
              onAlternatives={findAlternatives}
              onCloseAlternatives={() => setAlternativeView(null)}
              importing={importing}
              onFiles={(files) => importFiles(files)}
              onRemove={(id) => importFiles([], id)}
              favorites={favorites}
              setFavorites={setFavorites}
              ftp={profile.ftp}
              onRide={(workout) => {if(!workout.isTrainerTest&&!workout.isRampTest)remember(workout, .5).catch(() => {});launch({ workout, scale: 100 })}}
              addTo={addTo}
              onCancelAdd={leaveAdd}
              onAdd={(workout) => {
                if (addTo === today && todayPlannedWorkout) rideToday(workout);
                else scheduleOn(addTo, workout);
                leaveAdd();
              }}
              onSchedule={(workout) => openSchedule(workout)}
            />
          )}
          {activeTab === "calendar" && (
            <MobileCalendar
              sports={sportList}
              openAt={calendarAt?.day}
              today={today}
              monthly={monthly}
              setMonthly={setMonthly}
              plans={plans}
              onMove={openSchedule}
              onRemove={dropRide}
              timeOff={timeOff}
              event={planMeta?.config?.eventDate}
              hasPlan={hasPlan}
              onPlan={() => openTab("planner")}
              onOpen={setOpenRide}
              logs={logs}
              unsaved={unsavedRide}
              onSave={savePending}
              activities={history}
              since={past.since || (intervalsApiKey ? "" : FIRST)}
              outside={outside}
              library={CALENDAR_LIBRARY}
              ftp={profile.ftp}
              imperial={profile.imperial}
              launch={launch}
              onAdd={(day) => chooseFor(day, "calendar", { sport: sessions.days[day] ? "ride" : "" })}
              waiting={intervalsApiKey ? logs.filter((l) => !l.uploaded).length : 0}
              uploading={!!sending}
              onUpload={uploadUnsyncedRides}
            />
          )}
          {activeTab === "settings" && (
            <MobileSettings
              updates={updates}
              profile={profile}
              setProfile={setProfile}
              route={hardware.route}
              provider={provider}
              intervalsOn={intervalsOn}
              planOut={planOut}
              coros={coros}
              aiOn={aiOn}
              onAccount={setSheet}
              version={version}
              onRestore={onRestore}
              onSynced={() => loadSynced(true)}
              notify={showToast}
            />
          )}
          {activeTab === "devices" && (
            <MobileDevices hw={hw} imperial={profile.imperial} />
          )}
          {activeTab === "profile" && (
            <MobileProfile
              profile={profile}
              setProfile={setProfile}
              syncing={syncing}
              syncMessage={syncMessage}
              importedFtp={importedFtp}
              intervalsOn={intervalsOn}
              connected={!!intervalsApiKey}
              onImport={() =>
                intervalsApiKey ? sync(true) : openAccount()
              }
              onUseFtp={() => {
                setProfile((prev) => ({ ...prev, ftp: importedFtp, saved: true }));
                setSyncMessage("");
              }}
              onRampTest={(workout) => launch({ workout, scale: 100 })}
              status={trainingStatus}
              rampRate={loadState.rampRate}
              logs={logs}
              recentLogs={recentLogs}
              elsewhere={alsoDone}
              library={CALENDAR_LIBRARY}
              sending={sending}
              exportRide={exportRide}
              onProgress={() => openTab("progress")}
              onOpen={setOpenRide}
            />
          )}
          {activeTab === "progress" && progress}
        </div>}
      </main>

      <NavBar active={activeTab} last={last} onSelect={openTab} connected={connectedSensorCount} />
      {openedRide && (
        <RideSheet
          log={openedRide}
          workout={workoutOf(openedRide, CALENDAR_LIBRARY)}
          ftp={profile.ftp}
          busy={!!sending}
          uploads={intervalsOn}
          onExport={exportRide}
          onDelete={deleteRide}
          onForget={(log) => {
            setOpenRide("");
            outside.forget(log);
          }}
          onClose={() => setOpenRide("")}
        />
      )}
      {bankedScreen}
      {changeScreen}
      {timeOffScreen}
      {recordingChoice}
      {scheduleModalWorkout && (
        <ScheduleSheet
          workout={scheduleModalWorkout}
          from={moveFrom}
          today={today}
          plans={scheduleModalWorkout.sport ? {} : plans}
          library={CALENDAR_LIBRARY}
          onClose={() => setScheduleModalWorkout(null)}
          onAdd={(key) => {
            if (scheduleModalWorkout.session) moveSession(scheduleModalWorkout.session, moveFrom, key);
            else if (moveFrom) movePlan(moveFrom, key, scheduleModalWorkout);
            else if (scheduleModalWorkout.sport) addSport(key, scheduleModalWorkout);
            else scheduleOn(key, scheduleModalWorkout);
            setScheduleModalWorkout(null);
          }}
        />
      )}
      {rpeSummary && (
        <RideCompleteSheet
          ride={rpeSummary}
          ramp={rampOf(rpeSummary)}
          applyFtp={applyRampFtp}
          setApplyFtp={setApplyRampFtp}
          effort={selectedRpe}
          ratings={ratings} enjoyment={enjoyment} setEnjoyment={setEnjoyment} setEffort={setSelectedRpe}
          cause={failureCause}
          setCause={setFailureCause}
          saving={saving}
          uploads={!!intervalsApiKey && profile.autoUploadIntervals !== false}
          onSave={() => handleSaveRpe()}
          onDiscard={discardRide}
          onClose={closeRide}
        />
      )}
      {sheet === "account" && <AccountSheet onClose={() => setSheet("")} />}
      {sheet === "intervals" && (
        <IntervalsSheet
          p={provider}
          on={intervalsOn}
          onSwitch={switchConnection("useIntervals")}
          sync={importNow}
          syncing={syncing}
          syncMessage={syncMessage}
          onClose={() => setSheet("")}
        />
      )}
      {sheet === "coros" && <CorosSheet coros={coros} onClose={() => setSheet("")} />}
      {sheet === "coach" && (
        <CoachSheet p={provider} on={aiOn} onSwitch={switchConnection("useAi")} onClose={() => setSheet("")} />
      )}
      {<FileSheet notify={showToast} />}
      {shared}
    </div>
  );
}

export default function App() {
  // A restored backup changes what the screens have loaded, so they start again.
  const [start, setStart] = useState({ id: 0, notice: "" });
  return (
    <ErrorBoundary>
      <AeroTrainerApp
        key={start.id}
        notice={start.notice}
        onRestore={(notice) => {
          reload();
          setStart((s) => ({ id: s.id + 1, notice }));
        }}
      />
    </ErrorBoundary>
  );
}
