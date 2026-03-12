import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';

const DEFAULT_CONFIG = {
  lifts: {
    Squat: { t1Inc: 5, t2Inc: 5, t1Start: 60, t2Start: 45 },
    'Bench Press': { t1Inc: 2.5, t2Inc: 2.5, t1Start: 50, t2Start: 40 },
    'Overhead Press': { t1Inc: 2.5, t2Inc: 2.5, t1Start: 30, t2Start: 25 },
    Deadlift: { t1Inc: 5, t2Inc: 5, t1Start: 90, t2Start: 70 },
  },
  accessories: {
    'Lat Pulldown': { weight: 55, inc: 2.5 },
    'Dumbbell Row': { weight: 24, inc: 2 },
  },
  program: [
    { dayNum: 1, dayLabel: 'Day 1', t1: 'Squat', t2: 'Bench Press', t3: 'Lat Pulldown' },
    { dayNum: 2, dayLabel: 'Day 2', t1: 'Overhead Press', t2: 'Deadlift', t3: 'Dumbbell Row' },
    { dayNum: 3, dayLabel: 'Day 3', t1: 'Bench Press', t2: 'Squat', t3: 'Lat Pulldown' },
    { dayNum: 4, dayLabel: 'Day 4', t1: 'Deadlift', t2: 'Overhead Press', t3: 'Dumbbell Row' },
  ],
  schemes: {
    T1: [{ sets: 5, reps: 3, target: 15 }, { sets: 6, reps: 2, target: 12 }, { sets: 10, reps: 1, target: 10 }],
    T2: [{ sets: 3, reps: 10, target: 30 }, { sets: 3, reps: 8, target: 24 }, { sets: 3, reps: 6, target: 18 }],
    T3: { sets: 3, reps: 15, amrapTarget: 25 },
  },
};

const TAB = {
  SUMMARY: 'summary',
  HISTORY: 'history',
  SETTINGS: 'settings',
};

const SESSION_KEY = 'gzclp_sessions';
const CONFIG_KEY = 'gzclp_config';
const TIMER_KEY = 'gzclp_timer_end';
const TIMER_READY_HIDE_MS = 15000;

const deepClone = (obj) => JSON.parse(JSON.stringify(obj));
const parseRepNumber = (value) => {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
};

const calculateE1RM = (weight, reps) => {
  if (reps === 0) return 0;
  if (reps === 1) return weight;
  return Math.round(weight / (1.0278 - 0.0278 * reps));
};

const getRankColor = (rank) => {
  if (rank === 'Warlord') return '#f97316';
  if (rank === 'Knight') return '#34d399';
  if (rank === 'Warrior') return '#818cf8';
  return '#94a3b8';
};

export default function App() {
  const [userConfig, setUserConfig] = useState(deepClone(DEFAULT_CONFIG));
  const [sessions, setSessions] = useState([]);
  const [activeTab, setActiveTab] = useState(TAB.SUMMARY);
  const [activeSession, setActiveSession] = useState(null);
  const [timerEnd, setTimerEnd] = useState(null);
  const [timerDisplay, setTimerDisplay] = useState('00:00');
  const timerRef = useRef(null);
  const hideTimerRef = useRef(null);

  useEffect(() => {
    const load = async () => {
      try {
        const [cfgRaw, sessionsRaw, timerRaw] = await Promise.all([
          AsyncStorage.getItem(CONFIG_KEY),
          AsyncStorage.getItem(SESSION_KEY),
          AsyncStorage.getItem(TIMER_KEY),
        ]);
        if (cfgRaw) setUserConfig(JSON.parse(cfgRaw));
        if (sessionsRaw) setSessions(JSON.parse(sessionsRaw));
        if (timerRaw && Number(timerRaw) > Date.now()) setTimerEnd(Number(timerRaw));
      } catch {
        Alert.alert('Load warning', 'Could not load all saved app data.');
      }
    };
    load();
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(userConfig));
  }, [userConfig]);

  useEffect(() => {
    AsyncStorage.setItem(SESSION_KEY, JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    if (!timerEnd) {
      setTimerDisplay('00:00');
      clearInterval(timerRef.current);
      clearTimeout(hideTimerRef.current);
      AsyncStorage.removeItem(TIMER_KEY);
      return;
    }

    clearTimeout(hideTimerRef.current);
    AsyncStorage.setItem(TIMER_KEY, String(timerEnd));
    clearInterval(timerRef.current);

    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));
      if (remaining === 0) {
        setTimerDisplay('READY');
        clearInterval(timerRef.current);
        hideTimerRef.current = setTimeout(() => setTimerEnd(null), TIMER_READY_HIDE_MS);
        return;
      }
      const minutes = Math.floor(remaining / 60);
      const seconds = String(remaining % 60).padStart(2, '0');
      setTimerDisplay(`${minutes}:${seconds}`);
    };

    updateTimer();
    timerRef.current = setInterval(updateTimer, 250);

    return () => {
      clearInterval(timerRef.current);
      clearTimeout(hideTimerRef.current);
    };
  }, [timerEnd]);

  const streak = useMemo(() => {
    if (!sessions.length) return 0;
    const msPerDay = 1000 * 60 * 60 * 24;
    const uniqueDays = [...new Set(sessions.map((s) => {
      const d = new Date(s.timestamp);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }))].sort((a, b) => b - a);

    let value = 0;
    let lastDayStart = new Date();
    lastDayStart = new Date(lastDayStart.getFullYear(), lastDayStart.getMonth(), lastDayStart.getDate()).getTime();

    for (const dayStart of uniqueDays) {
      const diffDays = (lastDayStart - dayStart) / msPerDay;
      if (diffDays <= 3.5) {
        value += 1;
        lastDayStart = dayStart;
      } else {
        break;
      }
    }
    return value;
  }, [sessions]);

  const xpStats = useMemo(() => {
    const total = sessions.reduce((acc, s) => acc + (s.xp || 0), 0);
    const level = Math.floor(total / 500) + 1;
    const progress = ((total % 500) / 500) * 100;
    const rank = level < 3 ? 'Rookie' : level < 8 ? 'Warrior' : level < 15 ? 'Knight' : 'Warlord';
    return { total, level, rank, progress, remaining: 500 - (total % 500) };
  }, [sessions]);

  const liftStats = useMemo(() => {
    const stats = {};
    Object.keys(userConfig.lifts).forEach((lift) => {
      const liftSessions = sessions.filter((s) => s.t1Lift === lift);
      const lastT1 = [...liftSessions].reverse()[0];
      const lastT2 = [...sessions].reverse().find((s) => s.t2Lift === lift);
      const bestE1RM = liftSessions.length ? Math.max(...liftSessions.map((s) => s.t1e1rm || 0)) : 0;
      stats[lift] = {
        t1Weight: lastT1 ? (lastT1.t1Success ? lastT1.t1Weight + userConfig.lifts[lift].t1Inc : lastT1.t1Weight) : userConfig.lifts[lift].t1Start,
        t1Stage: lastT1 ? (lastT1.t1Success ? lastT1.t1Stage : (lastT1.t1Stage < 3 ? lastT1.t1Stage + 1 : 1)) : 1,
        t2Weight: lastT2 ? (lastT2.t2Success ? lastT2.t2Weight + userConfig.lifts[lift].t2Inc : lastT2.t2Weight) : userConfig.lifts[lift].t2Start,
        t2Stage: lastT2 ? (lastT2.t2Success ? lastT2.t2Stage : (lastT2.t2Stage < 3 ? lastT2.t2Stage + 1 : 1)) : 1,
        bestE1RM,
      };
    });

    const accessoryStats = {};
    Object.keys(userConfig.accessories).forEach((acc) => {
      const lastT3 = [...sessions].reverse().find((s) => s.t3Lift === acc);
      accessoryStats[acc] = lastT3
        ? (lastT3.t3Success ? lastT3.t3Weight + userConfig.accessories[acc].inc : lastT3.t3Weight)
        : userConfig.accessories[acc].weight;
    });

    return { lifts: stats, accessories: accessoryStats };
  }, [sessions, userConfig]);

  const nextDay = useMemo(() => {
    if (!sessions.length) return userConfig.program[0];
    const lastDayNum = sessions[sessions.length - 1].dayNum || 1;
    return userConfig.program[lastDayNum % 4];
  }, [sessions, userConfig.program]);

  const exportBackup = async () => {
    try {
      const payload = {
        app: 'gzclp-tracker',
        version: 1,
        exportedAt: new Date().toISOString(),
        config: userConfig,
        sessions,
      };
      const fileName = `gzclp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const uri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(uri, JSON.stringify(payload, null, 2), {
        encoding: FileSystem.EncodingType.UTF8,
      });

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert('Sharing unavailable', `Backup created at: ${uri}`);
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'application/json',
        dialogTitle: 'Export GZCLP backup',
        UTI: 'public.json',
      });
    } catch (error) {
      Alert.alert('Export failed', error?.message || 'Could not export backup file.');
    }
  };

  const importBackup = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        multiple: false,
        type: 'application/json',
        copyToCacheDirectory: true,
      });

      if (picked.canceled) return;
      const pickedFile = picked.assets?.[0];
      if (!pickedFile?.uri) {
        throw new Error('No file selected.');
      }

      const raw = await FileSystem.readAsStringAsync(pickedFile.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      const parsed = JSON.parse(raw);

      if (!parsed || !parsed.config || !Array.isArray(parsed.sessions)) {
        throw new Error('Invalid backup format. Expected config + sessions.');
      }

      setUserConfig(parsed.config);
      setSessions(parsed.sessions);
      setActiveSession(null);
      setTimerEnd(null);

      await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(parsed.config));
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(parsed.sessions));
      await AsyncStorage.removeItem(TIMER_KEY);

      Alert.alert('Import complete', `${parsed.sessions.length} sessions restored.`);
    } catch (error) {
      Alert.alert('Import failed', error?.message || 'Could not import backup file.');
    }
  };

  const startWorkout = () => {
    const t1 = liftStats.lifts[nextDay.t1];
    const t2 = liftStats.lifts[nextDay.t2];
    const t1Cfg = userConfig.schemes.T1[t1.t1Stage - 1];
    const t2Cfg = userConfig.schemes.T2[t2.t2Stage - 1];

    setActiveSession({
      dayNum: nextDay.dayNum,
      dayLabel: nextDay.dayLabel,
      date: new Date().toLocaleDateString(),
      t1: { lift: nextDay.t1, weight: t1.t1Weight, stage: t1.t1Stage, reps: Array(t1Cfg.sets).fill('') },
      t2: { lift: nextDay.t2, weight: t2.t2Weight, stage: t2.t2Stage, reps: Array(t2Cfg.sets).fill('') },
      t3: { lift: nextDay.t3, weight: liftStats.accessories[nextDay.t3], reps: Array(userConfig.schemes.T3.sets).fill('') },
    });
  };

  const saveWorkout = () => {
    if (!activeSession) return;
    const t1Cfg = userConfig.schemes.T1[activeSession.t1.stage - 1];
    const t2Cfg = userConfig.schemes.T2[activeSession.t2.stage - 1];

    const t1Reps = activeSession.t1.reps.map(parseRepNumber);
    const t2Reps = activeSession.t2.reps.map(parseRepNumber);
    const t3Reps = activeSession.t3.reps.map(parseRepNumber);

    const amrapReps = t1Reps[t1Reps.length - 1];
    const t1Success = t1Reps.every((r) => r >= t1Cfg.reps) && t1Reps.reduce((a, b) => a + b, 0) >= t1Cfg.target;
    const t2Success = t2Reps.every((r) => r >= t2Cfg.reps);
    const t3Success = t3Reps[t3Reps.length - 1] >= userConfig.schemes.T3.amrapTarget;

    const currentE1RM = calculateE1RM(activeSession.t1.weight, amrapReps);
    const best = liftStats.lifts[activeSession.t1.lift].bestE1RM;
    const isPR = currentE1RM > best;

    let sessionXP = 150 + (t1Success ? 50 : 0) + (isPR ? 100 : 0) + (t3Success ? 25 : 0);
    const streakMultiplier = 1 + (Math.min(streak + 1, 10) * 0.05);
    const finalXP = Math.round(sessionXP * streakMultiplier);

    setSessions((prev) => [...prev, {
      ...activeSession,
      t1Lift: activeSession.t1.lift,
      t1Weight: activeSession.t1.weight,
      t1Stage: activeSession.t1.stage,
      t1Reps,
      t1Success,
      t1e1rm: currentE1RM,
      isPR,
      t2Lift: activeSession.t2.lift,
      t2Weight: activeSession.t2.weight,
      t2Stage: activeSession.t2.stage,
      t2Reps,
      t2Success,
      t3Lift: activeSession.t3.lift,
      t3Weight: activeSession.t3.weight,
      t3Reps,
      t3Success,
      xp: finalXP,
      timestamp: Date.now(),
    }]);

    setActiveSession(null);
    setTimerEnd(null);
    setActiveTab(TAB.SUMMARY);
  };

  const renderSummary = () => (
    <View style={styles.sectionContainer}>
      <Pressable onPress={startWorkout} style={styles.mainButton}>
        <Text style={styles.mainButtonSub}>Next Quest</Text>
        <Text style={styles.mainButtonLabel}>⚔️ Enter Dungeon</Text>
        <Text style={styles.mainButtonDay}>{nextDay.dayLabel} · {nextDay.t1}</Text>
      </Pressable>

      <View style={styles.row}>
        <Card title="Power Score" value={String(Object.values(liftStats.lifts).reduce((a, b) => a + b.bestE1RM, 0))} />
        <Card title="Rank" value={xpStats.rank} valueColor={getRankColor(xpStats.rank)} />
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>🛡️ Current Arsenal</Text>
        {Object.entries(liftStats.lifts).map(([name, data]) => (
          <View key={name} style={styles.arsenalRow}>
            <View>
              <Text style={styles.itemName}>{name}</Text>
              <Text style={styles.small}>Best E1RM: {data.bestE1RM}kg</Text>
            </View>
            <Text style={styles.itemValue}>{data.t1Weight}kg</Text>
          </View>
        ))}
      </View>
    </View>
  );

  const renderHistory = () => (
    <View style={styles.sectionContainer}>
      {!sessions.length && <Text style={styles.placeholder}>Empty Chronicles...</Text>}
      {[...sessions].reverse().map((s) => (
        <View key={s.timestamp} style={styles.listItem}>
          <View style={styles.historyLeft}>
            <Text style={styles.itemName}>{s.date} · {s.t1Lift}</Text>
            <Text style={styles.small}>T2 {s.t2Lift} ({s.t2Success ? 'Pass' : 'Fail'}) · T3 {s.t3Lift} ({s.t3Success ? 'Gain' : 'Stay'})</Text>
            <Text style={[styles.small, s.t1Success ? styles.textIndigo : styles.textRose]}>{s.t1Weight}kg {s.t1Success ? 'Conquered' : 'Stalled'}</Text>
            {s.isPR ? <Text style={styles.prTag}>🔥 NEW PR</Text> : null}
          </View>
          <Text style={styles.itemValue}>+{s.xp}</Text>
        </View>
      ))}
    </View>
  );

  const updateLiftStart = (liftName, value) => {
    setUserConfig((prev) => {
      const next = deepClone(prev);
      next.lifts[liftName].t1Start = Number.isNaN(Number(value)) ? prev.lifts[liftName].t1Start : Number(value);
      return next;
    });
  };

  const clearData = () => {
    Alert.alert('Confirm purge', 'Delete all progress?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.multiRemove([SESSION_KEY, CONFIG_KEY, TIMER_KEY]);
          setSessions([]);
          setUserConfig(deepClone(DEFAULT_CONFIG));
          setActiveSession(null);
          setTimerEnd(null);
        },
      },
    ]);
  };

  const renderSettings = () => (
    <View style={styles.sectionContainer}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>⚒️ Base Weight Calibration</Text>
        {Object.entries(userConfig.lifts).map(([name, lift]) => (
          <View key={name} style={styles.listItem}>
            <Text style={styles.itemName}>{name}</Text>
            <TextInput
              keyboardType="number-pad"
              defaultValue={String(lift.t1Start)}
              onEndEditing={(e) => updateLiftStart(name, e.nativeEvent.text)}
              style={styles.input}
            />
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>📦 Backups</Text>
        <View style={styles.row}>
          <Pressable onPress={exportBackup} style={[styles.smallActionBtn, styles.smallActionPrimary]}>
            <Text style={styles.smallActionText}>Export JSON</Text>
          </Pressable>
          <Pressable onPress={importBackup} style={styles.smallActionBtn}>
            <Text style={styles.smallActionText}>Import JSON</Text>
          </Pressable>
        </View>
        <Text style={styles.small}>Use export weekly and store files in iCloud/Drive.</Text>
      </View>

      <Pressable onPress={clearData} style={styles.clearButton}><Text style={styles.clearButtonText}>Purge Character Progress</Text></Pressable>
    </View>
  );

  const updateRep = (tier, idx, value) => {
    setActiveSession((prev) => {
      if (!prev) return prev;
      const next = deepClone(prev);
      next[tier].reps[idx] = value.replace(/[^0-9]/g, '');
      return next;
    });
  };

  const getSchemeLabel = (tierKey, stage) => {
    if (tierKey === 't1') {
      const cfg = userConfig.schemes.T1[(stage || 1) - 1];
      return `${cfg.sets}x${cfg.reps}+`;
    }
    if (tierKey === 't2') {
      const cfg = userConfig.schemes.T2[(stage || 1) - 1];
      return `${cfg.sets}x${cfg.reps}`;
    }
    const cfg = userConfig.schemes.T3;
    return `${cfg.sets}x${cfg.reps}+`;
  };

  const renderTier = (tierKey, label, data) => (
    <View style={styles.tierCard}>
      <View style={styles.tierHead}>
        <Text style={styles.tierTitle}>{label}</Text>
        <Text style={styles.tierScheme}>{getSchemeLabel(tierKey, data.stage)}</Text>
      </View>
      <Text style={styles.itemName}>{data.lift} · {data.weight}kg{data.stage ? ` · Stage ${data.stage}` : ''}</Text>
      <View style={styles.repGrid}>
        {data.reps.map((rep, i) => (
          <View key={`${tierKey}-${i}`} style={styles.repCell}>
            <Text style={[styles.repLabel, i === data.reps.length - 1 && styles.repLabelAmrap]}>{i === data.reps.length - 1 ? 'AMRAP' : `SET ${i + 1}`}</Text>
            <TextInput
              keyboardType="number-pad"
              returnKeyType="done"
              style={[styles.repInput, i === data.reps.length - 1 && styles.repInputAmrap]}
              value={rep}
              placeholder=""
              autoFocus={tierKey === 't1' && i === 0}
              onChangeText={(val) => updateRep(tierKey, i, val)}
            />
          </View>
        ))}
      </View>
    </View>
  );

  const renderActiveSession = () => {
    if (!activeSession) return null;
    return (
      <View style={styles.sectionContainer}>
        <Text style={styles.questBanner}>🏹 {activeSession.dayLabel} Quest</Text>
        {renderTier('t1', 'Tier 1 • Main Lift', activeSession.t1)}
        {renderTier('t2', 'Tier 2 • Volume', activeSession.t2)}
        {renderTier('t3', 'Tier 3 • Accessory', activeSession.t3)}
        <Pressable onPress={saveWorkout} style={styles.mainButton}><Text style={styles.mainButtonLabel}>Submit Quest Result</Text></Pressable>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <Text style={styles.title}>GZCLP RPG ⚔️</Text>
          <View style={[styles.rankBadge, { borderColor: getRankColor(xpStats.rank) }]}>
            <Text style={[styles.rankText, { color: getRankColor(xpStats.rank) }]}>{xpStats.rank} Rank</Text>
          </View>
        </View>
        {streak > 1 ? <Text style={styles.streakText}>🔥 {streak} Day Streak</Text> : null}
        <Text style={styles.subTitle}>Level {xpStats.level} · {xpStats.total.toString().padStart(4, '0')} XP</Text>
        <Text style={styles.subTitle}>{xpStats.remaining} XP to next</Text>
        <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${xpStats.progress}%` }]} /></View>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={activeSession ? styles.workoutBodyContent : styles.bodyContent}>
        {activeSession ? renderActiveSession() : (
          activeTab === TAB.SUMMARY ? renderSummary() : activeTab === TAB.HISTORY ? renderHistory() : renderSettings()
        )}
      </ScrollView>

      {activeSession && (
        <View style={styles.workoutFooter}>
          <View style={styles.row}>
            <Pressable onPress={() => setTimerEnd(Date.now() + 90 * 1000)} style={styles.timerBtn}><Text style={styles.timerBtnText}>90s Rest</Text></Pressable>
            <Pressable onPress={() => setTimerEnd(Date.now() + 180 * 1000)} style={[styles.timerBtn, styles.timerBtnPrimary]}><Text style={styles.timerBtnText}>3m Rest</Text></Pressable>
          </View>
          {timerEnd ? (
            <View style={[styles.timerPill, timerDisplay === 'READY' && styles.timerPillDone]}>
              <View>
                <Text style={styles.timerCaption}>Resting</Text>
                <Text style={styles.timerText}>{timerDisplay}</Text>
              </View>
              <Pressable onPress={() => setTimerEnd(null)}><Text style={styles.timerStop}>Stop</Text></Pressable>
            </View>
          ) : null}
        </View>
      )}

      {!activeSession && (
        <View style={styles.nav}>
          <NavButton label="Hero" icon="🛡️" active={activeTab === TAB.SUMMARY} onPress={() => setActiveTab(TAB.SUMMARY)} />
          <NavButton label="Log" icon="📜" active={activeTab === TAB.HISTORY} onPress={() => setActiveTab(TAB.HISTORY)} />
          <NavButton label="Armory" icon="⚔️" active={activeTab === TAB.SETTINGS} onPress={() => setActiveTab(TAB.SETTINGS)} />
        </View>
      )}
    </SafeAreaView>
  );
}

function Card({ title, value, valueColor }) {
  return (
    <View style={styles.card}>
      <Text style={styles.small}>{title}</Text>
      <Text style={[styles.itemValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

function NavButton({ label, icon, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={styles.navBtn}>
      <Text style={styles.navIcon}>{icon}</Text>
      <Text style={[styles.navText, active && styles.navTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#05070a' },
  header: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#1e293b', backgroundColor: '#0b1220' },
  headerTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: '#fff', fontSize: 24, fontWeight: '800' },
  rankBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: '#111827' },
  rankText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  streakText: { color: '#f59e0b', fontSize: 12, marginTop: 8, fontWeight: '700' },
  subTitle: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  progressTrack: { height: 8, borderRadius: 999, backgroundColor: '#1e293b', marginTop: 10, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#4f46e5' },
  body: { flex: 1 },
  bodyContent: { padding: 16, paddingBottom: 120 },
  workoutBodyContent: { padding: 16, paddingBottom: 230 },
  sectionContainer: { gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  card: { flex: 1, backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#334155', borderRadius: 12, padding: 12, gap: 8 },
  cardTitle: { color: '#cbd5e1', fontWeight: '800', fontSize: 11, textTransform: 'uppercase' },
  listItem: { backgroundColor: '#0f172a', borderRadius: 12, borderWidth: 1, borderColor: '#334155', padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  arsenalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  historyLeft: { flexShrink: 1, gap: 2 },
  prTag: { color: '#f59e0b', fontWeight: '800', fontSize: 11, marginTop: 2 },
  textIndigo: { color: '#818cf8' },
  textRose: { color: '#fb7185' },
  itemName: { color: '#e2e8f0', fontWeight: '700' },
  itemValue: { color: '#818cf8', fontWeight: '800' },
  small: { color: '#94a3b8', fontSize: 11 },
  placeholder: { color: '#94a3b8', textAlign: 'center', marginTop: 20 },
  mainButton: { backgroundColor: '#4f46e5', padding: 14, borderRadius: 14, alignItems: 'center', gap: 3 },
  mainButtonSub: { color: '#c7d2fe', fontSize: 10, textTransform: 'uppercase', fontWeight: '700' },
  mainButtonLabel: { color: '#fff', fontWeight: '800', fontSize: 16 },
  mainButtonDay: { color: '#cbd5e1', fontSize: 11, fontWeight: '700' },
  smallActionBtn: { flex: 1, backgroundColor: '#334155', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 8, alignItems: 'center' },
  smallActionPrimary: { backgroundColor: '#4f46e5' },
  smallActionText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  nav: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#0f172a', borderTopWidth: 1, borderTopColor: '#1e293b', flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 10 },
  navBtn: { paddingHorizontal: 16, paddingVertical: 8, alignItems: 'center', gap: 2 },
  navIcon: { fontSize: 14 },
  navText: { color: '#94a3b8', fontWeight: '700', fontSize: 11 },
  navTextActive: { color: '#818cf8' },
  questBanner: { color: '#818cf8', fontWeight: '800', fontSize: 12, textTransform: 'uppercase' },
  tierCard: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#334155', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 9, gap: 8 },
  tierHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tierTitle: { color: '#a5b4fc', textTransform: 'uppercase', fontSize: 11, fontWeight: '700' },
  tierScheme: { color: '#cbd5e1', fontSize: 11, fontWeight: '700' },
  repGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  repCell: { width: 52, gap: 4 },
  repLabel: { color: '#94a3b8', fontSize: 9, fontWeight: '700', textAlign: 'center' },
  repLabelAmrap: { color: '#f59e0b' },
  repInput: { width: 52, backgroundColor: '#020617', color: '#fff', borderWidth: 1, borderColor: '#334155', borderRadius: 8, textAlign: 'center', paddingVertical: 6 },
  repInputAmrap: { borderColor: '#f59e0b', color: '#f59e0b' },
  timerBtn: { flex: 1, backgroundColor: '#334155', borderRadius: 10, padding: 10, alignItems: 'center' },
  timerBtnPrimary: { backgroundColor: '#4f46e5' },
  timerBtnText: { color: '#fff', fontWeight: '700' },
  input: { minWidth: 80, color: '#fff', borderWidth: 1, borderColor: '#334155', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#020617' },
  clearButton: { backgroundColor: 'rgba(244,63,94,0.15)', borderWidth: 1, borderColor: '#f43f5e', padding: 14, borderRadius: 12, alignItems: 'center' },
  clearButtonText: { color: '#fb7185', fontWeight: '700' },
  workoutFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 18,
    backgroundColor: '#05070a',
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    gap: 10,
  },
  timerPill: { backgroundColor: '#4f46e5', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timerPillDone: { backgroundColor: '#e11d48' },
  timerCaption: { color: '#cbd5e1', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  timerText: { color: '#fff', fontWeight: '800', fontSize: 20 },
  timerStop: { color: '#cbd5e1', fontWeight: '700' },
});
