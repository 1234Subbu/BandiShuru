import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Mic, MicOff, Send, X } from 'lucide-react';
import bandiBuddyAvatar from '../assets/images/bandibuddy_avatar.jpg';
import {
  parseReferralRecordFromNotif,
  type AppNotification,
  type AppUser,
  type PaymentRecord,
  type TripRecord,
  type VehicleType,
} from '../types/fleet';
import type { PostRidePrefill, PrefillEmployee } from './PostRideForm';

type AssistantLang = 'en' | 'te';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actionTag?: string;
}

interface AICoPilotAssistantProps {
  currentUser: AppUser;
  trips: TripRecord[];
  payments: PaymentRecord[];
  notifications: AppNotification[];
  coinsBalance: number;
  isAdmin: boolean;
  aboveMobilePostButton: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onNavigateActiveRides: () => void;
  onNavigatePendingPayments: () => void;
  onNavigateReferAndEarn: () => void;
  onPrefillPostRide: (prefill: PostRidePrefill) => void;
}

type SpeechRecognitionResultLike = ArrayLike<{ transcript: string }> & {
  isFinal?: boolean;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous?: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((e: { results: ArrayLike<SpeechRecognitionResultLike> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function hasTeluguScript(text: string): boolean {
  return /[\u0C00-\u0C7F]/.test(text);
}

function parseTimeTo24h(text: string): string | null {
  // Match e.g. "11:30 PM", "9 am", "23:15", "11:30pm"
  const m12 = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (m12) {
    let hour = Number(m12[1]);
    const minute = Number(m12[2] || '0');
    const isPm = m12[3].toLowerCase().startsWith('p');
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (isPm && hour !== 12) hour += 12;
      if (!isPm && hour === 12) hour = 0;
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }
  const m24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m24) {
    return `${String(Number(m24[1])).padStart(2, '0')}:${m24[2]}`;
  }
  return null;
}

function formatLocalYMD(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function stripLocationPunctuation(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?–—\-|/]+/, '')
    .replace(/[\s.,;:!?–—\-|/]+$/, '')
    .trim();
}

function cleanPlace(raw: string): string {
  return stripLocationPunctuation(
    raw.replace(
      /\b(at|by|on|with|without|no|for|around|today|tomorrow|escort|guard|employees?|emp|pax|fare|rs|inr)\b.*$/i,
      ''
    )
  );
}

function extractEmployeesList(text: string): PrefillEmployee[] {
  const employees: PrefillEmployee[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    // Strip leading numbering/bullets like "1. ", "2) ", "- ", "• ", "* "
    const line = rawLine.replace(/^\s*(?:\d+[.)]\s*|[-*•]+\s*)/, '').trim();
    if (!line) continue;

    // Must contain a 10-digit Indian mobile number (allowing optional +91 / spaces / dashes)
    const phoneMatch = line.match(/(?:\+91[\s-]?)?([6-9]\d{4}[\s-]?\d{5}|\d{10})\b/);
    if (!phoneMatch) continue;

    // Skip obvious ride-header lines that happen to contain digits (e.g., fare/date)
    const phoneRaw = phoneMatch[0];
    const phoneClean = phoneMatch[1].replace(/\D/g, '').slice(-10);
    if (phoneClean.length !== 10) continue;

    // Skip lines that look like a main route line rather than an employee row
    if (/\bfrom\s+.+\s+to\b/i.test(line) && !line.includes('|') && line.split(/[,-]/).length < 3) {
      continue;
    }

    const phoneIdx = line.indexOf(phoneRaw);
    const beforeRaw = line.slice(0, phoneIdx);
    const afterRaw = line.slice(phoneIdx + phoneRaw.length);

    // Clean leading/trailing delimiters ("-", ",", "|", ":", ";")
    const cleanSegment = (s: string) =>
      s
        .replace(/^[\s\-–—,|:/;]+/, '')
        .replace(/[\s\-–—,|:/;]+$/, '')
        .trim();

    let name = cleanSegment(beforeRaw);
    let location = cleanSegment(afterRaw);

    // Handle "Name, Location, Phone" or "Name - Location" if after is empty and before has delimiter
    if (!location) {
      const splitBefore = name.split(/\s*(?:[-–—|]|\s*,\s*)\s*/).filter(Boolean);
      if (splitBefore.length >= 2) {
        name = splitBefore[0].trim();
        location = splitBefore.slice(1).join(', ').trim();
      }
    }

    // Handle case where name came after phone (rare: "9876543210 - Ramesh - Kondapur")
    if (!name && location) {
      const parts = location.split(/\s*(?:[-–—|]|\s*,\s*)\s*/).filter(Boolean);
      name = parts[0] || '';
      location = parts.slice(1).join(', ').trim();
    }

    // Strip label prefixes like "Name:", "Mob:", "Loc:" and trailing punctuation
    name = stripLocationPunctuation(
      name.replace(/^(?:name|emp(?:loyee)?)\s*[:=-]?\s*/i, '')
    );
    location = stripLocationPunctuation(
      location.replace(/^(?:loc(?:ation)?|pickup|drop|address)\s*[:=-]?\s*/i, '')
    );

    if (name.length >= 2) {
      employees.push({
        name,
        mobile: phoneClean,
        location: location.length >= 2 ? location : undefined,
      });
    }
  }

  // Fallback: handle single-line semicolon-separated or repeated inline "1. Name 9876543210 Loc 2. ..."
  if (employees.length === 0) {
    const inlineParts = text.split(/(?=\b\d+[.)]\s+[A-Za-z\u0C00-\u0C7F])/);
    if (inlineParts.length > 1) {
      for (const part of inlineParts) {
        const cleaned = part.replace(/^\s*\d+[.)]\s*/, '').trim();
        const phoneMatch = cleaned.match(/(?:\+91[\s-]?)?([6-9]\d{4}[\s-]?\d{5}|\d{10})\b/);
        if (!phoneMatch) continue;
        const phoneClean = phoneMatch[1].replace(/\D/g, '').slice(-10);
        const idx = cleaned.indexOf(phoneMatch[0]);
        const name = stripLocationPunctuation(cleaned.slice(0, idx));
        const location = stripLocationPunctuation(cleaned.slice(idx + phoneMatch[0].length));
        if (name.length >= 2) {
          employees.push({
            name,
            mobile: phoneClean,
            location: location.length >= 2 ? location : undefined,
          });
        }
      }
    }
  }

  return employees;
}

function extractPostRidePrefill(text: string): PostRidePrefill {
  const lower = text.toLowerCase();
  const prefill: PostRidePrefill = { nonce: Date.now() };
  const firstLine = text.split(/\r?\n/)[0] || text;

  // Trip Type
  if (/\blogout\b|లాగౌట్/i.test(text)) prefill.shiftType = 'Logout';
  else if (/\blogin\b|లాగిన్/i.test(text)) prefill.shiftType = 'Login';

  // Route (English "from X to Y" — check first line first to avoid spanning employee list)
  const enRoute =
    firstLine.match(/\bfrom\s+(.+?)\s+\bto\s+(.+)/i) ||
    text.match(/\bfrom\s+([^\n]+?)\s+\bto\s+([^\n]+)/i);
  if (enRoute) {
    prefill.mainPickupLocation = cleanPlace(enRoute[1]);
    prefill.finalDropLocation = cleanPlace(enRoute[2]);
  } else {
    // Telugu "X నుండి Y వరకు / కి"
    const teRoute = text.match(/([^\s,\n]+(?:\s+[^\s,\n]+)?)\s+నుండి\s+([^\s,\n]+(?:\s+[^\s,\n]+)?)\s*(?:వరకు|కి)?/);
    if (teRoute) {
      const stripTeParticles = (s: string) =>
        stripLocationPunctuation(
          s
            .replace(/^(?:కి|లో|కోసం|నుండి)\s+/u, '')
            .replace(/\s+(?:వరకు|కి|లో|కోసం)$/u, '')
        );
      prefill.mainPickupLocation = stripTeParticles(teRoute[1]);
      prefill.finalDropLocation = stripTeParticles(teRoute[2]);
    }
  }

  // Relative Date (Tomorrow vs Today; default to Today)
  const targetDate = new Date();
  if (/\btomorrow\b|రేపు/i.test(text)) {
    targetDate.setDate(targetDate.getDate() + 1);
  }
  prefill.travelDate = formatLocalYMD(targetDate);

  // Time
  const parsedTime = parseTimeTo24h(text);
  if (parsedTime) {
    prefill.shiftTime = parsedTime;
    prefill.reportingTime = parsedTime;
  }

  // Escort + Amount (strict negation check FIRST!)
  const escortNegated =
    /\b(?:no\s+escort|without\s+escort|escort\s+no|escort\s+not\s+required|escort\s*[:=-]?\s*false|escort\s*[:=-]?\s*off|no\s+guard|without\s+guard)\b|ఎస్కార్ట్\s*(?:వద్దు|అవసరం\s*లేదు|లేదు)/i.test(
      text
    );
  if (escortNegated) {
    prefill.escortRequired = false;
    prefill.escortAmount = 0;
  } else {
    const escortAmtMatch = text.match(/(?:escort|guard|ఎస్కార్ట్|గార్డ్)\D{0,12}?(\d{2,5})\b/i);
    const escortAmt = escortAmtMatch ? Number(escortAmtMatch[1]) : 0;
    const escortExplicitlyPositive =
      /\b(?:escort\s+required|with\s+escort|escort\s+yes|escort\s*[:=-]?\s*true|escort\s*[:=-]?\s*on|add\s+escort|need\s+escort|guard\s+required|with\s+guard)\b|ఎస్కార్ట్\s*(?:కావాలి|అవసరం|ఉంది)/i.test(
        text
      ) || escortAmt > 0;
    if (escortExplicitlyPositive) {
      prefill.escortRequired = true;
      if (escortAmt > 0) prefill.escortAmount = escortAmt;
    } else if (/\bescort\b|\bguard\b/i.test(text)) {
      // Bare mention without positive confirmation or amount: leave OFF safely
      prefill.escortRequired = false;
      prefill.escortAmount = 0;
    }
  }

  // Extract multi-line employee rows
  const extractedEmployees = extractEmployeesList(text);
  if (extractedEmployees.length > 0) {
    prefill.employees = extractedEmployees;
    prefill.passengerCount = extractedEmployees.length;
  }

  // Explicit employee count (only override if larger than extracted list)
  const empMatch = text.match(/(\d{1,3})\s*(?:employees?|emp|passengers?|pax|people|members?|మంది)/i);
  if (empMatch) {
    const explicitCount = Number(empMatch[1]);
    if (!prefill.passengerCount || explicitCount > prefill.passengerCount) {
      prefill.passengerCount = explicitCount;
    }
  }

  // Vehicle type
  const vehicleMap: Array<[RegExp, VehicleType]> = [
    [/\bhatchback\b/i, 'Hatchback'],
    [/\bsedan\b/i, 'Sedan'],
    [/\bsuv\b|\binnova\b/i, 'SUV'],
    [/\bmuv\b|\bertiga\b/i, 'MUV'],
    [/\btempo\b|\btraveller\b/i, 'Tempo Traveller'],
    [/\bbus\b/i, 'Bus'],
  ];
  for (const [re, vt] of vehicleMap) {
    if (re.test(lower)) {
      prefill.vehicleType = vt;
      break;
    }
  }

  // Fare amount (avoid grabbing escort amount or phone numbers)
  const fareMatch = text.match(/(?:fare|amount|payout|price|rate|₹|rs\.?)\s*(\d{3,6})\b/i);
  if (fareMatch) {
    const val = Number(fareMatch[1]);
    if (val !== prefill.escortAmount) prefill.expectedPaymentAmount = val;
  }

  // Payment type
  if (/later\s*payment/i.test(lower)) prefill.paymentType = 'Later payment';
  else if (/spot\s*payment/i.test(lower)) prefill.paymentType = 'Spot payment';

  return prefill;
}

export const AICoPilotAssistant: React.FC<AICoPilotAssistantProps> = ({
  currentUser,
  trips,
  payments,
  notifications,
  coinsBalance,
  aboveMobilePostButton,
  open: controlledOpen,
  onOpenChange,
  onNavigateActiveRides,
  onNavigatePendingPayments,
  onNavigateReferAndEarn,
  onPrefillPostRide,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const [showIntroLabel, setShowIntroLabel] = useState(true);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (controlledOpen === undefined) setInternalOpen(resolved);
    onOpenChange?.(resolved);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowIntroLabel(false);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, []);
  const [lang, setLang] = useState<AssistantLang>(() => {
    if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('te')) {
      return 'te';
    }
    return 'en';
  });
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState('');
  const [micTone, setMicTone] = useState<'error' | 'tip'>('error');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const liveTranscriptRef = useRef<string>('');
  const submittedFromMicRef = useRef<boolean>(false);
  const userStoppedMicRef = useRef<boolean>(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const geminiApiKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() || '';

  const stopMediaTracks = () => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      mediaStreamRef.current = null;
    }
  };

  const transcribeBlobWithGemini = async (audioBlob: Blob): Promise<string> => {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
      reader.readAsDataURL(audioBlob);
    });

    const mimeType = audioBlob.type || 'audio/webm';
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
        geminiApiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: 'Transcribe this audio accurately in English or Telugu (as spoken) and return only the transcribed text',
                },
                { inlineData: { mimeType, data: base64Data } },
              ],
            },
          ],
        }),
      }
    );

    if (!resp.ok) {
      throw new Error(`Transcription service error (${resp.status})`);
    }
    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (json.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  };

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi ${currentUser.fullName.split(' ')[0]}! I'm BandiBuddy. Ask me in English or తెలుగు to view active rides, pending payments, referral coins, or auto-fill a new ride.`,
    },
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort?.();
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      recognitionRef.current = null;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore cleanup errors
      }
      mediaRecorderRef.current = null;
      stopMediaTracks();
    };
  }, []);

  const pushAssistant = (text: string, actionTag?: string) => {
    setMessages((prev) => [
      ...prev,
      { id: `ai_${Date.now()}_${Math.random()}`, role: 'assistant', text, actionTag },
    ]);
  };

  const handleCommand = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setMicError('');

    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}_${Math.random()}`, role: 'user', text: trimmed },
    ]);
    setInput('');

    const replyTe = lang === 'te' || hasTeluguScript(trimmed);
    const lower = trimmed.toLowerCase();

    // 1. Active Rides
    if (
      /\bactive\s*rides?\b|\blive\s*rides?\b|\bin\s*progress\b|\bmy\s*trips?\b|ఆక్టివ్|యాక్టివ్|నడుస్తున్న/i.test(
        trimmed
      )
    ) {
      const activeTrips = trips.filter((t) => !['Trip Completed', 'Cancelled'].includes(t.status));
      const preview = activeTrips
        .slice(0, 3)
        .map((t) => `• ${t.routeSummary}`)
        .join('\n');
      onNavigateActiveRides();
      if (replyTe) {
        pushAssistant(
          activeTrips.length === 0
            ? 'ప్రస్తుతం ఆక్టివ్ రైడ్స్ లేవు. ఆక్టివ్ రైడ్స్ పేజీ ఓపెన్ చేశాను.'
            : `ప్రస్తుతం ${activeTrips.length} ఆక్టివ్ రైడ్స్ ఉన్నాయి:\n${preview}`,
          'Opened Active Rides'
        );
      } else {
        pushAssistant(
          activeTrips.length === 0
            ? 'You have 0 active rides right now. Opened Active Rides view.'
            : `You have ${activeTrips.length} active ride${activeTrips.length === 1 ? '' : 's'}:\n${preview}`,
          'Opened Active Rides'
        );
      }
      return;
    }

    // 2. Pending Payments
    if (
      /\bpending\s*payments?\b|\bunsettled\b|\bpayments?\b|\bspot\s*payment\b|పేమెంట్|బకాయి|డబ్బులు/i.test(
        trimmed
      )
    ) {
      const pending = payments.filter((p) => p.status !== 'Paid');
      const totalAmt = pending.reduce((sum, p) => sum + (Number(p.agreedAmount) || 0), 0);
      onNavigatePendingPayments();
      if (replyTe) {
        pushAssistant(
          pending.length === 0
            ? 'పెండింగ్ పేమెంట్స్ ఏవీ లేవు — అన్నీ సెటిల్ అయ్యాయి!'
            : `${pending.length} పెండింగ్ పేమెంట్స్ ఉన్నాయి (మొత్తం ₹${totalAmt.toLocaleString()}). పేమెంట్స్ పేజీ ఓపెన్ చేశాను.`,
          'Opened Payments'
        );
      } else {
        pushAssistant(
          pending.length === 0
            ? 'No pending payments — everything is settled!'
            : `Found ${pending.length} pending payment${
                pending.length === 1 ? '' : 's'
              } totaling ₹${totalAmt.toLocaleString()}. Opened Payments view.`,
          'Opened Payments'
        );
      }
      return;
    }

    // 3. Refer & Earn / Coins
    if (
      /\brefer\b|\breferrals?\b|\bcoins?\b|\bwallet\b|\bearn\b|రిఫర్|రిఫరల్|కాయిన్స్|కాయిన్/i.test(
        trimmed
      )
    ) {
      const referrals = notifications
        .filter((n) => n.category === 'referral_signup')
        .map(parseReferralRecordFromNotif)
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
      const summary = referrals
        .slice(0, 3)
        .map((r) => `• ${r.referredName}: ${r.completedRides}/2`)
        .join('\n');
      onNavigateReferAndEarn();
      if (replyTe) {
        pushAssistant(
          `మీ కాయిన్స్ బ్యాలెన్స్: 🪙 ${coinsBalance} Coins\nమొత్తం రిఫరల్స్: ${referrals.length}${
            summary ? `\n${summary}` : ''
          }\nRefer & Earn పేజీ ఓపెన్ చేశాను.`,
          'Opened Refer & Earn'
        );
      } else {
        pushAssistant(
          `Your balance: 🪙 ${coinsBalance} Coins · ${referrals.length} referral${
            referrals.length === 1 ? '' : 's'
          }${summary ? `\n${summary}` : ''}\nOpened Refer & Earn.`,
          'Opened Refer & Earn'
        );
      }
      return;
    }

    // 4. Post / Auto-Fill a Ride (also triggers when multi-line employee list with phone numbers is pasted)
    const hasPhoneRows = /(?:\+91[\s-]?)?(?:[6-9]\d{4}[\s-]?\d{5}|\d{10})\b/.test(trimmed);
    if (
      hasPhoneRows ||
      /\bpost\b|\bcreate\s*ride\b|\bnew\s*ride\b|\blogout\s*ride\b|\blogin\s*ride\b|\bfrom\s+.+\s+to\s+|రైడ్\s*పోస్ట్|నుండి\s+.+/i.test(
        trimmed
      )
    ) {
      if (currentUser.role === 'driver') {
        pushAssistant(
          replyTe
            ? 'కొత్త రైడ్స్ పోస్ట్ చేయడం supervisors మాత్రమే చేయగలరు. ట్రిప్స్ అంగీకరించడానికి Available Rides చూడండి.'
            : 'Only supervisors can post new rides. You can check Available Rides to accept trips.',
          'Supervisors Only'
        );
        return;
      }
      const prefill = extractPostRidePrefill(trimmed);
      onPrefillPostRide(prefill);
      const parts: string[] = [];
      if (prefill.shiftType) parts.push(prefill.shiftType);
      if (prefill.mainPickupLocation || prefill.finalDropLocation) {
        parts.push(
          `${prefill.mainPickupLocation || '—'} → ${prefill.finalDropLocation || '—'}`
        );
      }
      if (prefill.travelDate) parts.push(prefill.travelDate);
      if (prefill.reportingTime) parts.push(prefill.reportingTime);
      if (prefill.escortRequired === true) {
        parts.push(
          prefill.escortAmount ? `Escort ₹${prefill.escortAmount}` : 'Escort'
        );
      } else if (prefill.escortRequired === false) {
        parts.push('No Escort');
      }
      if (prefill.employees && prefill.employees.length > 0) {
        parts.push(`${prefill.employees.length} Employee${prefill.employees.length === 1 ? '' : 's'} added`);
      } else if (prefill.passengerCount) {
        parts.push(`${prefill.passengerCount} Employees`);
      }
      const empPreview =
        prefill.employees && prefill.employees.length > 0
          ? '\n' +
            prefill.employees
              .slice(0, 5)
              .map(
                (emp, i) =>
                  `${i + 1}. ${emp.name} (${emp.mobile})${emp.location ? ` · ${emp.location}` : ''}`
              )
              .join('\n')
          : '';
      const summary = parts.length > 0 ? parts.join(' · ') : '';

      if (replyTe) {
        pushAssistant(
          summary
            ? `Post Ride ఫారమ్‌లో ఈ వివరాలు నింపాను:\n${summary}${empPreview}\nదయచేసి చెక్ చేసి "Publish Ride" నొక్కండి.`
            : 'Post Ride ఫారమ్ ఓపెన్ చేశాను. వివరాలు నింపి "Publish Ride" నొక్కండి.',
          prefill.employees?.length
            ? `Pre-filled ${prefill.employees.length} Employees`
            : 'Pre-filled Post Ride'
        );
      } else {
        pushAssistant(
          summary
            ? `Opened Post Ride form & pre-filled:\n${summary}${empPreview}\nPlease review and tap "Publish Ride" to confirm.`
            : 'Opened the Post Ride form. Fill in details and tap "Publish Ride".',
          prefill.employees?.length
            ? `Pre-filled ${prefill.employees.length} Employees`
            : 'Pre-filled Post Ride'
        );
      }
      return;
    }

    // Fallback help
    if (lower.length > 0) {
      pushAssistant(
        replyTe
          ? 'నన్ను ఇలా అడగండి:\n• "active rides చూపించు"\n• "pending payments చూపించు"\n• "నా coins మరియు referrals చూపించు"\n• "Post a logout ride from Gachibowli to Madhapur at 11:30 PM"'
          : 'Try asking:\n• "Show active rides"\n• "Open pending payments"\n• "Open refer list"\n• "Post a logout ride from Gachibowli to Madhapur at 11:30 PM with escort 500"'
      );
    }
  };

  const showKeyboardMicFallback = () => {
    setMicTone('tip');
    setMicError(
      'Browser voice service unavailable here — tap the 🎤 Mic icon on your phone keyboard to speak, or type below!'
    );
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
  };

  const toggleMic = async () => {
    setMicError('');
    setMicTone('error');

    // Primary Method: MediaRecorder + Gemini Flash Audio (when VITE_GEMINI_API_KEY is configured)
    if (geminiApiKey && typeof MediaRecorder !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      if (listening && mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        setListening(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          setListening(false);
          stopMediaTracks();
          const blob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          audioChunksRef.current = [];
          if (blob.size < 100) {
            setMicError('No voice detected. Tap the mic and speak closer to your phone.');
            return;
          }
          setTranscribing(true);
          try {
            const transcript = await transcribeBlobWithGemini(blob);
            if (transcript) {
              setInput(transcript);
              handleCommand(transcript);
            } else {
              setMicError('No voice detected. Tap the mic and speak closer to your phone.');
            }
          } catch {
            showKeyboardMicFallback();
          } finally {
            setTranscribing(false);
          }
        };

        recorder.onerror = () => {
          setListening(false);
          stopMediaTracks();
          showKeyboardMicFallback();
        };

        mediaRecorderRef.current = recorder;
        setListening(true);
        recorder.start();
      } catch (err) {
        setListening(false);
        stopMediaTracks();
        const errName = (err as { name?: string })?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setMicError(
            'Microphone permission blocked. Please allow mic access in your browser settings or open the app in a full browser tab.'
          );
        } else {
          showKeyboardMicFallback();
        }
      }
      return;
    }

    // Fallback Method: Built-in Web Speech API + Graceful Keyboard Mic Fallback
    if (listening && recognitionRef.current) {
      userStoppedMicRef.current = true;
      const pendingTranscript = liveTranscriptRef.current.trim();
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setListening(false);
      if (pendingTranscript && !submittedFromMicRef.current) {
        submittedFromMicRef.current = true;
        handleCommand(pendingTranscript);
      }
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showKeyboardMicFallback();
      return;
    }

    // Clean up and abort any previous SpeechRecognition instance before starting a new one
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort?.();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }

    liveTranscriptRef.current = '';
    submittedFromMicRef.current = false;
    userStoppedMicRef.current = false;

    const recognition = new Ctor();
    recognition.lang = lang === 'te' ? 'te-IN' : 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 3;

    recognition.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const alt = res?.[0]?.transcript || '';
        if (res?.isFinal) finalText += `${alt} `;
        else interimText += `${alt} `;
      }
      const combined = `${finalText}${interimText}`.replace(/\s+/g, ' ').trim();
      liveTranscriptRef.current = combined;
      setInput(combined);
    };

    recognition.onerror = (event) => {
      const errCode = event?.error || '';
      if (errCode === 'aborted') {
        setListening(false);
        return;
      }
      setListening(false);
      if (errCode === 'network' || errCode === 'service-not-allowed') {
        showKeyboardMicFallback();
      } else if (errCode === 'not-allowed') {
        setMicError(
          'Microphone permission blocked. Please allow mic access in your browser settings or open the app in a full browser tab.'
        );
      } else if (errCode === 'no-speech') {
        if (!liveTranscriptRef.current.trim()) {
          setMicError('No voice detected. Tap the mic and speak closer to your phone.');
        }
      } else if (errCode === 'audio-capture') {
        setMicError('No microphone found. Check that your mic is connected and enabled.');
      } else {
        showKeyboardMicFallback();
      }
    };

    recognition.onend = () => {
      setListening(false);
      const transcript = liveTranscriptRef.current.trim();
      if (transcript && !submittedFromMicRef.current) {
        submittedFromMicRef.current = true;
        handleCommand(transcript);
      }
      if (userStoppedMicRef.current) {
        userStoppedMicRef.current = false;
      }
    };

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      showKeyboardMicFallback();
    }
  };

  const canPostRide = currentUser.role !== 'driver';

  const quickChips: Array<{ label: string; command: string }> =
    lang === 'te'
      ? [
          { label: 'Active Rides చూపించు', command: 'active rides చూపించు' },
          { label: 'Pending Payments', command: 'pending payments చూపించు' },
          { label: 'Refer & Coins', command: 'నా coins మరియు referrals చూపించు' },
          ...(canPostRide
            ? [
                {
                  label: 'Post a Ride',
                  command: 'Post a logout ride from Gachibowli to Madhapur at 11:30 PM',
                },
              ]
            : []),
        ]
      : [
          { label: 'Show Active Rides', command: 'Show Active Rides' },
          { label: 'Pending Payments', command: 'Pending Payments' },
          { label: 'Open Refer List', command: 'Open Refer List' },
          ...(canPostRide ? [{ label: 'Post a Ride', command: 'Post a Ride' }] : []),
        ];

  const fabPositionClass = aboveMobilePostButton
    ? 'bottom-[78px] sm:bottom-6 right-5 sm:right-6'
    : 'bottom-5 sm:bottom-6 right-5 sm:right-6';

  const drawerBottomClass = aboveMobilePostButton
    ? 'bottom-[136px] sm:bottom-[86px]'
    : 'bottom-[78px] sm:bottom-[86px]';

  return (
    <>
      {/* Sleek Floating BandiBuddy Avatar Button (expands "Buddy" on hover) */}
      <motion.button
        whileTap={{ scale: 0.96 }}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close BandiBuddy' : 'Open BandiBuddy Assistant'}
        title="BandiBuddy"
        className={`group fixed ${fabPositionClass} z-40 h-12 rounded-full bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white shadow-xl shadow-sky-950/35 border border-emerald-400/75 inline-flex items-center justify-center overflow-hidden transition-all duration-200 ${
          open ? 'w-12 p-0' : 'p-1'
        }`}
      >
        {open ? (
          <X className="w-5 h-5" />
        ) : (
          <>
            <span className="w-9 h-9 rounded-full overflow-hidden border border-emerald-300/80 bg-[#071426] shrink-0">
              <img
                src={bandiBuddyAvatar}
                alt="BandiBuddy"
                className="w-full h-full object-cover scale-[1.34]"
              />
            </span>
            <span
              className={`overflow-hidden whitespace-nowrap text-xs font-bold tracking-wide transition-all duration-300 ease-out ${
                showIntroLabel
                  ? 'max-w-[72px] opacity-100 pl-2 pr-2.5'
                  : 'max-w-0 opacity-0 group-hover:max-w-[72px] group-hover:opacity-100 group-hover:pl-2 group-hover:pr-2.5 group-focus-visible:max-w-[72px] group-focus-visible:opacity-100 group-focus-visible:pl-2 group-focus-visible:pr-2.5'
              }`}
            >
              Buddy
            </span>
          </>
        )}
      </motion.button>

      {/* Compact Chat Drawer */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className={`fixed ${drawerBottomClass} right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] max-w-[360px] h-[min(500px,calc(100vh-148px))] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col`}
          >
            {/* Header */}
            <div className="shrink-0 px-3.5 py-2.5 bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-full overflow-hidden border border-emerald-400/80 bg-[#071426] flex items-center justify-center shrink-0">
                  <img
                    src={bandiBuddyAvatar}
                    alt="BandiBuddy"
                    className="w-full h-full object-cover scale-[1.34]"
                  />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold leading-tight truncate">BandiBuddy</p>
                  <p className="text-[10px] text-sky-200 leading-tight">
                    {transcribing
                      ? 'Transcribing...'
                      : listening
                      ? 'Listening...'
                      : 'Voice & Text Co-Pilot'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {/* EN / తెలుగు toggle */}
                <button
                  type="button"
                  onClick={() => setLang((prev) => (prev === 'en' ? 'te' : 'en'))}
                  className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[10px] font-bold tracking-wide"
                  title="Switch voice & reply language"
                >
                  {lang === 'en' ? 'EN' : 'తెలుగు'}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close AI Assistant"
                  className="p-1 rounded-lg hover:bg-white/15"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 bg-slate-50/60">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-line ${
                      m.role === 'user'
                        ? 'bg-[#0A192F] text-white rounded-br-sm'
                        : 'bg-white border border-slate-200 text-[#0F172A] rounded-bl-sm shadow-xs'
                    }`}
                  >
                    {m.text}
                    {m.actionTag && (
                      <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-full bg-sky-50 text-[#0284C7] border border-sky-200/80 text-[10px] font-bold">
                        {m.actionTag}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Action Chips (always visible 2x2 grid — zero horizontal scrollbar) */}
            <div className="shrink-0 px-2.5 py-2 border-t border-slate-100 bg-white grid grid-cols-2 gap-1.5">
              {quickChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleCommand(chip.command)}
                  className="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#0284C7] border border-sky-200/80 text-[11px] font-semibold text-center leading-tight truncate transition-colors"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {micError && (
              <p
                className={`shrink-0 px-3 py-1.5 text-[11px] font-medium border-t ${
                  micTone === 'tip'
                    ? 'text-sky-900 bg-sky-50 border-sky-200'
                    : 'text-red-700 bg-red-50 border-red-100'
                }`}
              >
                {micError}
              </p>
            )}

            {/* Input + Mic + Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCommand(input);
              }}
              className="shrink-0 p-2.5 border-t border-slate-200 bg-white flex items-end gap-1.5"
            >
              <textarea
                ref={textareaRef}
                rows={input.includes('\n') ? Math.min(4, input.split('\n').length) : 1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleCommand(input);
                  }
                }}
                placeholder={
                  listening
                    ? lang === 'te'
                      ? 'వింటున్నాను...'
                      : 'Listening...'
                    : lang === 'te'
                    ? 'ఇక్కడ టైప్ చేయండి / పేస్ట్ చేయండి...'
                    : 'Type, paste list, or tap mic...'
                }
                className="flex-1 min-w-0 px-3 py-2 text-xs input-field resize-none leading-snug max-h-24"
              />
              <button
                type="button"
                onClick={toggleMic}
                aria-label={listening ? 'Stop listening' : 'Start voice input'}
                className={`relative p-2 rounded-xl border shrink-0 transition-colors ${
                  listening
                    ? 'bg-red-600 border-red-600 text-white animate-pulse'
                    : 'bg-slate-50 border-slate-200 text-[#0A192F] hover:bg-sky-50'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                className="p-2 rounded-xl bg-[#0A192F] text-white hover:bg-[#133563] disabled:opacity-40 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
