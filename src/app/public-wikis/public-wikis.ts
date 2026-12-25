import { isBoardVisibility, type BoardVisibility } from '../board-visibility';
import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import { PlacePhotoDirective } from '../place-photo.directive';
import { boardCoverPhotoUrl, stablePlacePhotoUrl } from '../place-photo';
import { AfterViewChecked, Component, computed, ElementRef, HostListener, inject, Injector, LOCALE_ID, OnDestroy, OnInit, PLATFORM_ID, signal, ViewChild, type WritableSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { httpsCallable, type Functions } from 'firebase/functions';
import { AtlasService } from '../atlas.service';
import type { AtlasItem } from '../atlas.models';
import { AuthService } from '../auth.service';
import { getFirebaseFirestore, getFirebaseFunctions } from '../firebase.client';
import {
  buildPublicWikiLiveItem,
  type PublicWikiCatalogItem,
  sortPublicAtlases,
} from '../public-wiki-catalog';
import { ThemeService } from '../theme.service';
import { ThemeToggleComponent } from '../theme-toggle/theme-toggle';
import { AccountMenuComponent } from '../account-menu/account-menu';
import { WorkspaceSidebarComponent } from '../workspace-sidebar/workspace-sidebar';
import { WorkspaceNavigationService } from '../workspace-navigation/workspace-navigation';
import { LanguageSwitcherComponent } from '../language-switcher/language-switcher';
import { MobileMenuComponent } from '../mobile-menu/mobile-menu';
import type { VideoLibraryItem } from '../video-library/video-library.models';
import { isPropertyBoardContent } from '../boards/property-board';
import { PicamoAssistantService } from '../kiwi/picamo-assistant.service';
import { PICAMO_AVATAR, PICAMO_CITY_GUIDE } from '../../../functions/src/city-guide';

const CITIES_CATEGORY = 'Cities';
const UNIVERSITIES_CATEGORY = 'Universities';
const OTHERS_CATEGORY = 'Others';
const HOME_PREFERENCES_STORAGE_PREFIX = 'living-wiki:home-preferences';
const HOME_ICON_URLS = {
  boards: '/assets/image/home-icons/my-boards.png',
  cities: '/assets/image/home-icons/my-cities.png',
  songs: '/assets/image/home-icons/my-songs.png',
  trips: '/assets/image/home-icons/my-trips.png',
  trove: '/assets/image/home-icons/my-trove.png',
} as const;
const PUBLIC_WIKI_CATEGORIES = [CITIES_CATEGORY, UNIVERSITIES_CATEGORY, OTHERS_CATEGORY] as const;
const PUBLIC_BOARD_ICON = /^(?:dashboard|travel_explore|restaurant|local_cafe|beach_access|festival|hiking|museum|shopping_bag|favorite|auto_awesome|public|sports_handball)$/;
type PublicWikiCategory = (typeof PUBLIC_WIKI_CATEGORIES)[number];
const PUBLIC_WIKI_SORTS = [
  { value: 'az', label: 'A-Z' },
  { value: 'population', label: $localize`Population` },
  { value: 'density', label: $localize`Density` },
  { value: 'region', label: $localize`Region` },
  { value: 'time', label: $localize`Time` },
  { value: 'temp', label: $localize`Temp` },
] as const;
type PublicWikiVisibleSortMode = (typeof PUBLIC_WIKI_SORTS)[number]['value'];
type PublicWikiSortMode = 'featured' | PublicWikiVisibleSortMode;
type MobileCitySortMode = Extract<PublicWikiVisibleSortMode, 'population' | 'temp' | 'region' | 'az'>;

interface MobileHomeCard {
  id: string;
  title: string;
  chip: string;
  icon: string;
  accent: string;
  link: string;
  imageUrl?: string;
  imageAlt?: string;
}

interface MobileHomeSection {
  id: string;
  label: string;
  icon: string;
  iconImageUrl?: string;
  addLabel: string;
  addLink: string;
  cards: MobileHomeCard[];
  totalCount: number;
}

interface MobileBoardCard {
  id: string;
  title: string;
  subtitle: string;
  notes: string;
  type: string;
  status: string;
  imageUrl: string;
  audioPreviewUrl: string;
  spotifyTrackId: string;
  spotifyTrackUrl: string;
  spotifyUri: string;
  spotifyArtistName: string;
  spotifyAlbumName: string;
  spotifyArtworkUrl: string;
  tags: string[];
  shortSummary: string;
  entityName: string;
  locationText: string;
  searchText: string;
}

interface MobileBoard {
  id: string;
  kind: 'standard' | 'walking-tour' | 'driving-tour';
  sortOrder: number;
  ownerUserId: string;
  ownerPublicSlug: string;
  ownerDisplayName: string;
  ownerPhotoUrl: string;
  ownerProfileIcon: string;
  ownerProfilePictureType: 'icon' | 'image' | null;
  visibility: BoardVisibility;
  title: string;
  description: string;
  icon: string;
  tone: string;
  imageUrl: string;
  logoUrl: string;
  likeCount: number;
  isProperty?: boolean;
  cardCount?: number;
  imageWebpSrcset?: string;
  cards: MobileBoardCard[];
  createdAt: string;
  updatedAt: string;
  searchText: string;
}

interface MobileDiscoverSessionCache {
  uid: string;
  boards: MobileBoard[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  usesNewestFirstQuery: boolean;
  hasMore: boolean;
  cachedAt: number;
}

let mobileDiscoverSessionCache: MobileDiscoverSessionCache | null = null;
let mobilePropertySessionCache: MobileDiscoverSessionCache | null = null;

interface MobileFriend {
  userId: string;
  email: string;
  displayName: string;
  photoURL: string;
  profileIcon: string;
  profilePictureType: 'icon' | 'image' | null;
}

const GLOBAL_REGION_ORDER = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania', 'Other'];
const TEMPERATURE_BATCH_SIZE = 25;
const TEMPERATURE_TONES = [
  { min: 100, from: '#9f1239', via: '#e11d48', to: '#fb923c', surface: 'rgba(225,29,72,0.2)', border: 'rgba(225,29,72,0.45)' },
  { min: 94, from: '#c2410c', via: '#f97316', to: '#facc15', surface: 'rgba(249,115,22,0.2)', border: 'rgba(249,115,22,0.45)' },
  { min: 86, from: '#ca8a04', via: '#eab308', to: '#bef264', surface: 'rgba(234,179,8,0.2)', border: 'rgba(234,179,8,0.42)' },
  { min: 78, from: '#0f766e', via: '#14b8a6', to: '#67e8f9', surface: 'rgba(20,184,166,0.18)', border: 'rgba(20,184,166,0.4)' },
  { min: 68, from: '#1d4ed8', via: '#0ea5e9', to: '#7dd3fc', surface: 'rgba(14,165,233,0.18)', border: 'rgba(14,165,233,0.4)' },
  { min: -100, from: '#1e3a8a', via: '#2563eb', to: '#93c5fd', surface: 'rgba(37,99,235,0.18)', border: 'rgba(37,99,235,0.42)' },
] as const;
const TEMPERATURE_NEUTRAL_TONE = {
  from: '#475569',
  via: '#64748b',
  to: '#94a3b8',
  surface: 'rgba(100,116,139,0.14)',
  border: 'rgba(148,163,184,0.3)',
} as const;
const TIME_TONES = [
  { start: 5, end: 7, from: '#075985', via: '#0891b2', to: '#fde68a', surface: 'rgba(14,165,233,0.12)', border: 'rgba(14,165,233,0.34)', icon: 'wb_twilight', iconColor: '#fde68a' },
  { start: 7, end: 12, from: '#1e3a8a', via: '#2563eb', to: '#93c5fd', surface: 'rgba(37,99,235,0.14)', border: 'rgba(37,99,235,0.34)', icon: 'wb_sunny', iconColor: '#facc15' },
  { start: 12, end: 17, from: '#3b82f6', via: '#67e8f9', to: '#b7f7ef', surface: 'rgba(103,232,249,0.16)', border: 'rgba(45,212,191,0.36)', icon: 'wb_sunny', iconColor: '#facc15' },
  { start: 17, end: 20, from: '#7c3aed', via: '#c4b5fd', to: '#fbcfe8', surface: 'rgba(196,181,253,0.18)', border: 'rgba(167,139,250,0.38)', icon: 'wb_twilight', iconColor: '#fb923c' },
  { start: 20, end: 23, from: '#a78bfa', via: '#c4b5fd', to: '#f5d0fe', surface: 'rgba(196,181,253,0.2)', border: 'rgba(167,139,250,0.4)', icon: 'wb_twilight', iconColor: '#f97316' },
  { start: 23, end: 24, from: '#0f172a', via: '#1d4ed8', to: '#2563eb', surface: 'rgba(29,78,216,0.18)', border: 'rgba(37,99,235,0.4)', icon: 'dark_mode', iconColor: '#bfdbfe' },
  { start: 0, end: 5, from: '#020617', via: '#0f172a', to: '#1e3a8a', surface: 'rgba(15,23,42,0.28)', border: 'rgba(30,64,175,0.42)', icon: 'dark_mode', iconColor: '#bfdbfe' },
] as const;
const TIME_NEUTRAL_TONE = {
  from: '#334155',
  via: '#64748b',
  to: '#cbd5e1',
  surface: 'rgba(100,116,139,0.14)',
  border: 'rgba(148,163,184,0.3)',
  icon: 'schedule',
  iconColor: '#e2e8f0',
} as const;
const POPULATION_TONE = {
  from: '#0f172a',
  via: '#334155',
  to: '#64748b',
  surface: 'rgba(51,65,85,0.16)',
  border: 'rgba(100,116,139,0.36)',
} as const;
const DENSITY_TONES = [
  { min: 20_000, from: '#0f172a', via: '#1f2937', to: '#475569', surface: 'rgba(15,23,42,0.22)', border: 'rgba(71,85,105,0.48)' },
  { min: 10_000, from: '#111827', via: '#374151', to: '#6b7280', surface: 'rgba(31,41,55,0.18)', border: 'rgba(75,85,99,0.42)' },
  { min: 3_000, from: '#3730a3', via: '#4f46e5', to: '#a5b4fc', surface: 'rgba(79,70,229,0.16)', border: 'rgba(99,102,241,0.38)' },
  { min: 1_000, from: '#0f766e', via: '#5eead4', to: '#ccfbf1', surface: 'rgba(45,212,191,0.16)', border: 'rgba(20,184,166,0.36)' },
  { min: 0, from: '#c7d2fe', via: '#e9d5ff', to: '#f5d0fe', surface: 'rgba(233,213,255,0.16)', border: 'rgba(216,180,254,0.34)' },
] as const;
const DENSITY_NEUTRAL_TONE = {
  from: '#475569',
  via: '#64748b',
  to: '#94a3b8',
  surface: 'rgba(100,116,139,0.14)',
  border: 'rgba(148,163,184,0.3)',
} as const;

const MOBILE_CITY_SORTS: Array<{ value: MobileCitySortMode; label: string }> = [
  { value: 'population', label: $localize`Pop` },
  { value: 'temp', label: $localize`Temp` },
  { value: 'region', label: $localize`Region` },
  { value: 'az', label: 'A-Z' },
];
const MOBILE_BOARD_STORAGE_KEY = 'livingwiki-boards-v1';
const MOBILE_BOARD_ACTIONS_STORAGE_KEY = 'lw-board-actions';
const MOBILE_DEMO_BOARD_IDS = new Set(['board-summer-places', 'board-eats', 'board-weekend']);
const HOME_SECTION_PAGE_SIZE = 10;
const HOME_BOARD_QUERY_PAGE_SIZE = HOME_SECTION_PAGE_SIZE + 1;
const MOBILE_DISCOVER_SESSION_CACHE_TTL_MS = 2 * 60 * 1000;
const DISCOVER_SEARCH_QUERY_PAGE_SIZE = 50;
const DISCOVER_SEARCH_DEBOUNCE_MS = 140;
const DISCOVER_AUTOLOAD_ROOT_MARGIN_PX = 600;
const PUBLIC_WIKI_AUTOLOAD_ROOT_MARGIN_PX = 520;

export function sortDiscoverBoardsNewestFirst<T extends { id: string; title: string; createdAt: string }>(boards: T[]): T[] {
  return [...boards].sort((left, right) => {
    const rightCreated = Date.parse(right.createdAt) || 0;
    const leftCreated = Date.parse(left.createdAt) || 0;
    return rightCreated - leftCreated
      || left.title.localeCompare(right.title)
      || left.id.localeCompare(right.id);
  });
}

export function shouldAutoLoadDiscoverBoards(options: {
  isDiscoverRoute: boolean;
  isPropertiesRoute?: boolean;
  isIntersecting: boolean;
  hasMore: boolean;
  loading: boolean;
}): boolean {
  return (options.isDiscoverRoute || Boolean(options.isPropertiesRoute))
    && options.isIntersecting
    && options.hasMore
    && !options.loading;
}

export function shouldAutoLoadPublicWikis(options: {
  isIntersecting: boolean;
  hasMore: boolean;
  loading: boolean;
}): boolean {
  return options.isIntersecting && options.hasMore && !options.loading;
}

export function shouldFallbackDiscoverNewestFirstQuery(error: unknown, isFirstPage: boolean): boolean {
  if (!isFirstPage || !error || typeof error !== 'object') return false;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
  return code === 'failed-precondition' || code === 'firestore/failed-precondition';
}

export function appendDiscoverBoardPage<T extends { id: string; title: string; createdAt: string }>(
  existingBoards: T[],
  incomingBoards: T[],
): T[] {
  const incomingById = new Map(incomingBoards.map((board) => [board.id, board]));
  const stableExistingBoards = existingBoards.map((board) => {
    const updatedBoard = incomingById.get(board.id);
    if (!updatedBoard) return board;
    incomingById.delete(board.id);
    return updatedBoard;
  });
  return [
    ...stableExistingBoards,
    ...sortDiscoverBoardsNewestFirst([...incomingById.values()]),
  ];
}

type DiscoverBoardSearchDocument = {
  board: MobileBoard;
  ordinal: number;
  title: string;
  overview: string;
  cardTitles: string;
  places: string;
  details: string;
  all: string;
};

function isPropertyBoard(board: MobileBoard): boolean {
  return board.isProperty ?? isPropertyBoardContent(board);
}

export function normalizeDiscoverSearchValue(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function discoverSearchDocument(board: MobileBoard, ordinal: number): DiscoverBoardSearchDocument {
  const title = normalizeDiscoverSearchValue(board.title);
  const overview = normalizeDiscoverSearchValue([
    board.description,
    board.ownerDisplayName,
    board.ownerPublicSlug,
    board.kind,
    board.searchText,
  ].join(' '));
  const cardTitles = normalizeDiscoverSearchValue(
    board.cards.map((card) => `${card.title} ${card.entityName}`).join(' '),
  );
  const places = normalizeDiscoverSearchValue(
    board.cards.map((card) => `${card.subtitle} ${card.entityName} ${card.locationText}`).join(' '),
  );
  const details = normalizeDiscoverSearchValue(board.cards.map((card) => [
    card.notes,
    card.shortSummary,
    card.type,
    card.status,
    card.spotifyArtistName,
    card.spotifyAlbumName,
    card.tags.join(' '),
    card.searchText,
  ].join(' ')).join(' '));
  return {
    board,
    ordinal,
    title,
    overview,
    cardTitles,
    places,
    details,
    all: `${title} ${overview} ${cardTitles} ${places} ${details}`,
  };
}

function discoverSearchScore(document: DiscoverBoardSearchDocument, query: string): number | null {
  const tokens = [...new Set(query.split(' ').filter(Boolean))];
  if (!tokens.length || !tokens.every((token) => document.all.includes(token))) return null;

  let score = 0;
  if (document.title === query) score += 1_200;
  else if (document.title.startsWith(query)) score += 900;
  else if (document.title.includes(query)) score += 700;
  if (document.cardTitles.includes(query)) score += 420;
  if (document.places.includes(query)) score += 340;
  if (document.overview.includes(query)) score += 220;
  if (document.details.includes(query)) score += 120;

  const startsWithToken = (value: string, token: string): boolean =>
    value.split(' ').some((word) => word.startsWith(token));
  for (const token of tokens) {
    if (startsWithToken(document.title, token)) score += 150;
    else if (document.title.includes(token)) score += 100;
    if (startsWithToken(document.cardTitles, token)) score += 75;
    else if (document.cardTitles.includes(token)) score += 50;
    if (startsWithToken(document.places, token)) score += 60;
    else if (document.places.includes(token)) score += 40;
    if (document.overview.includes(token)) score += 25;
    if (document.details.includes(token)) score += 10;
  }
  return score;
}

const CITY_DENSITY_PER_KM2_BY_KEY: Record<string, number> = {
  'abu dhabi': 110,
  abidjan: 14900,
  accra: 6800,
  'addis ababa': 6100,
  ahmedabad: 12000,
  alexandria: 6000,
  amherst: 550,
  amsterdam: 5200,
  ankara: 2200,
  asheville: 790,
  athens: 7500,
  atlanta: 1418,
  auckland: 2400,
  austin: 1250,
  avalon: 480,
  baghdad: 13500,
  baltimore: 2900,
  bandung: 14700,
  bangkok: 5300,
  barcelona: 16000,
  beijing: 1300,
  belgrade: 3400,
  berlin: 4127,
  'belo horizonte': 7600,
  bengaluru: 11900,
  birmingham: 560,
  'birmingham uk': 4300,
  bogota: 4400,
  boise: 1146,
  bordeaux: 5200,
  boston: 5532,
  brasília: 530,
  brussels: 7500,
  budapest: 3300,
  'buenos aires': 15100,
  buffalo: 2400,
  busan: 4300,
  cairo: 19376,
  calgary: 1600,
  'cape may': 550,
  'cape town': 1944,
  caracas: 4400,
  casablanca: 14500,
  charleston: 530,
  charlotte: 1120,
  chengdu: 1800,
  chennai: 17000,
  chester: 4200,
  chicago: 4600,
  chongqing: 390,
  'cocoa beach': 940,
  columbus: 1600,
  copenhagen: 7000,
  dalian: 1200,
  dallas: 1500,
  dammam: 2100,
  'dar es salaam': 3300,
  delhi: 12100,
  denver: 1830,
  detroit: 1830,
  dhaka: 29069,
  doha: 4610,
  dongguan: 1800,
  dubai: 860,
  dublin: 4900,
  durban: 2400,
  edinburgh: 1900,
  edmonton: 1360,
  florence: 3700,
  fortaleza: 8300,
  foshan: 1900,
  fukuoka: 4700,
  gainesville: 897,
  geneva: 12500,
  glasgow: 3600,
  guadalajara: 8900,
  guangzhou: 2000,
  guayaquil: 7400,
  hamburg: 2500,
  hangzhou: 1600,
  harbin: 700,
  hartford: 2700,
  helsinki: 3100,
  hiroshima: 1300,
  'ho chi minh city': 4500,
  'hong kong': 6800,
  honolulu: 2200,
  houston: 1400,
  hyderabad: 10500,
  incheon: 2900,
  indianapolis: 950,
  istanbul: 3000,
  jacksonville: 480,
  jakarta: 16000,
  jeddah: 5400,
  jerusalem: 7400,
  jinan: 1300,
  johannesburg: 3200,
  kanazawa: 990,
  kano: 10000,
  karachi: 24000,
  'key west': 1700,
  khartoum: 4300,
  kinshasa: 1709,
  kolkata: 24000,
  'kuala lumpur': 7700,
  'kuwait city': 6200,
  kyoto: 1800,
  lagos: 14000,
  lahore: 6300,
  'las vegas': 1781,
  lima: 3700,
  lisbon: 6500,
  ljubljana: 1100,
  london: 5711,
  'los angeles': 3124,
  luanda: 6500,
  lyon: 10800,
  madrid: 5400,
  manchester: 4700,
  manila: 43000,
  marrakech: 688,
  marseille: 3600,
  medellín: 6500,
  media: 2900,
  medina: 2400,
  melbourne: 500,
  memphis: 800,
  'mexico city': 6200,
  miami: 4866,
  milan: 7600,
  minneapolis: 3100,
  monterrey: 3800,
  montreal: 4700,
  moscow: 4950,
  mumbai: 21665,
  muscat: 1800,
  nagoya: 7000,
  nairobi: 7967,
  nanjing: 1400,
  nantucket: 90,
  naples: 8200,
  nara: 1300,
  nashville: 580,
  'new orleans': 900,
  'new york city': 11232,
  northampton: 770,
  'ocean city nj': 1150,
  'oklahoma city': 430,
  orlando: 1100,
  osaka: 12100,
  oslo: 1800,
  ottawa: 365,
  palermo: 4100,
  paris: 20360,
  philadelphia: 4500,
  phoenix: 1200,
  pittsburgh: 2100,
  portland: 1900,
  porto: 5600,
  prague: 2700,
  pune: 5600,
  qingdao: 1200,
  'quebec city': 1200,
  raleigh: 1300,
  recife: 7400,
  richmond: 1500,
  'rio de janeiro': 5300,
  riyadh: 2500,
  rochester: 2200,
  rome: 2200,
  'saint petersburg': 3900,
  'salt lake city': 720,
  salvador: 3900,
  'san diego': 1700,
  'san francisco': 7300,
  'san jose': 2300,
  'san juan': 3100,
  'santa fe': 650,
  santiago: 9000,
  'são paulo': 7400,
  sapporo: 1700,
  savannah: 534,
  seattle: 3479,
  sedona: 240,
  seoul: 15900,
  seville: 4900,
  shanghai: 3900,
  shenyang: 1100,
  shenzhen: 7100,
  singapore: 8210,
  'st augustine': 610,
  stockholm: 5200,
  surabaya: 8700,
  surat: 13700,
  suzhou: 1700,
  sydney: 430,
  taipei: 9600,
  tampa: 1313,
  tehran: 11800,
  'tel aviv': 8300,
  'the hamptons': 230,
  tianjin: 1300,
  tokyo: 6463,
  toronto: 4427,
  tucson: 890,
  turin: 6800,
  'turks caicos': 40,
  valencia: 5900,
  vancouver: 5749,
  venice: 620,
  vienna: 4600,
  'virginia beach': 720,
  warsaw: 3600,
  'washington dc': 4300,
  wuhan: 1300,
  'xi an': 1300,
  yangon: 8700,
  zagreb: 1200,
  zurich: 4700,
};

const COUNTRY_REGION_HINTS: Array<{ region: string; countries: string[] }> = [
  {
    region: 'Africa',
    countries: ['Algeria', 'Democratic Republic of the Congo', 'Egypt', 'Ghana', 'Kenya', 'Morocco', 'Nigeria', 'South Africa'],
  },
  {
    region: 'Americas',
    countries: ['Argentina', 'Brazil', 'Canada', 'Chile', 'Colombia', 'Mexico', 'Peru', 'Puerto Rico', 'Turks and Caicos Islands', 'United States'],
  },
  {
    region: 'Asia',
    countries: ['China', 'India', 'Israel', 'Japan', 'Qatar', 'Singapore', 'South Korea', 'Taiwan', 'Thailand', 'Turkey'],
  },
  {
    region: 'Europe',
    countries: ['Austria', 'Belgium', 'Czech Republic', 'Denmark', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Netherlands', 'Norway', 'Poland', 'Portugal', 'Spain', 'Sweden', 'United Kingdom'],
  },
  {
    region: 'Oceania',
    countries: ['Australia', 'New Zealand'],
  },
];

interface CityTemperatureReading {
  fahrenheit: number;
  fetchedAt: string;
}

interface CityTemperatureCoordinates {
  latitude: number;
  longitude: number;
}

interface OpenMeteoLocationResponse {
  current?: {
    temperature_2m?: number | null;
    time?: string | null;
  } | null;
}

interface OpenMeteoGeocodingResult {
  name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  country?: string | null;
  admin1?: string | null;
}

interface OpenMeteoGeocodingResponse {
  results?: OpenMeteoGeocodingResult[] | null;
}

interface PublicWikiStickerAttribute {
  id: string;
  label: string;
  value: string;
  caption: string;
  captionIcon?: string;
  icon: string;
  palette: string;
}

interface PublicWikiFeelingSticker {
  label: string;
  icon: string;
  palette: string;
}

@Component({
  selector: 'app-public-wikis',
  imports: [
    PlacePhotoDirective,
    DecimalPipe,
    RouterLink,
    ThemeToggleComponent,
    FormsModule,
    AccountMenuComponent,
    WorkspaceSidebarComponent,
    LanguageSwitcherComponent,
    MobileMenuComponent,
  ],
  templateUrl: './public-wikis.html',
  styleUrls: ['./public-wikis.css', '../library-page.css', './picamo-welcome.css', './welcome-theme.css', './welcome.css', './discover.css'],
})
export class PublicWikisComponent implements OnInit, AfterViewChecked, OnDestroy {
  readonly picamoAssistant = inject(PicamoAssistantService);
  readonly picamoAvatar = PICAMO_AVATAR;
  readonly picamoArtwork = PICAMO_CITY_GUIDE;
  readonly picamoText = {
    knows: $localize`Picamo™ Knows`,
    letsExplore: $localize`Let’s explore`,
    yourGuide: $localize`Your guide, Picamo™`,
    meet: $localize`Meet Picamo™`,
    yourPlace: $localize`Your place. Your guide.`,
    ready: $localize`Ready to find your next discovery? Let’s explore together.`,
    exploreWith: $localize`Explore with Picamo™`,
    picks: $localize`Picamo™ Picks`,
    curiosity: $localize`A little curiosity goes a long way.`,
    invitation: $localize`Where shall we explore?`,
  };
  readonly discoverLabels = {
    discover: $localize`Discover`,
    like: $localize`Like board`,
    unlike: $localize`Unlike board`,
    save: $localize`Save board`,
    unsave: $localize`Remove saved board`,
    share: $localize`Share board`,
  };
  readonly templateText = {
    message1: $localize`Change`,
    message2: $localize`Choose`,
    message3: $localize`Universities`,
    message4: $localize`Cities`,
    message5: $localize`Explore properties`,
    message6: $localize`Explore more`,
    message7: $localize`Search properties`,
    message8: $localize`Search public boards`,
    message9: $localize` so far`,
    message10: $localize`Searching more boards…`,
    message11: $localize`No matching boards`,
    message12: $localize`Try an address, place, agent, or property feature.`,
    message13: $localize`Try a title, place, creator, card, or topic.`,
    message14: $localize`No properties yet.`,
    message15: $localize`No boards yet.`,
    message16: $localize`Not reported`,
    message17: $localize`Institution`,
    message18: $localize`Loading the next 10…`,
    message19: $localize`More LivingWiki pages load as you scroll`,
    message20: $localize`universities`,
    message21: $localize`cities`,
    message22: $localize`match`,
    message23: $localize`matches`,
    message24: $localize` logo`,
    message25: $localize` image`,
    message26: $localize`Browse all universities`,
    message27: $localize`Browse all cities`,
    message28: $localize`Universities`,
    message29: $localize`Cities`,
    message30: $localize`Previous `,
    message31: $localize`More `,
    message32: $localize`Explore properties`,
    message33: $localize`Explore more boards`,
    message34: $localize`Search properties`,
    message35: $localize`Search public boards`,
    message36: $localize`Search addresses, places, agents, or features…`,
    message37: $localize`Search titles, places, creators, or topics…`,
    message38: $localize` cover image`,
    message39: $localize` people per square kilometer`,
    message40: $localize`People per square kilometer`,
  };
  @ViewChild('directorySearchInput') private directorySearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('discoverLoadSentinel')
  set discoverLoadSentinel(element: ElementRef<HTMLElement> | undefined) {
    this.discoverLoadSentinelElement = element?.nativeElement ?? null;
    this.observeDiscoverLoadSentinel();
  }
  @ViewChild('publicWikiLoadSentinel')
  set publicWikiLoadSentinel(element: ElementRef<HTMLElement> | undefined) {
    this.publicWikiLoadSentinelElement = element?.nativeElement ?? null;
    this.observePublicWikiLoadSentinel();
  }
  private readonly localeId = inject(LOCALE_ID);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly atlasService = inject(AtlasService);
  private readonly authService = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly workspaceNavigation = inject(WorkspaceNavigationService);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly firestore: Firestore | null = this.isBrowser ? getFirebaseFirestore() : null;
  private readonly functions: Functions | null = this.isBrowser ? getFirebaseFunctions() : null;

  readonly isSignedIn = this.authService.isAuthenticated;
  readonly liveWikis = signal<PublicWikiCatalogItem[]>([]);
  readonly mobileBoards = signal<MobileBoard[]>([]);
  readonly mobileDiscoverBoards = signal<MobileBoard[]>([]);
  readonly mobileFriends = signal<MobileFriend[]>([]);
  readonly mobileVideos = signal<VideoLibraryItem[]>([]);
  readonly mobileBoardsLoading = signal(false);
  readonly mobileDiscoverLoading = signal(false);
  readonly mobileDiscoverError = signal(false);
  readonly discoverSearchTerm = signal('');
  readonly mobileFriendsLoading = signal(false);
  readonly mobileVideosLoading = signal(false);
  readonly likedBoardIds = signal<Set<string>>(new Set());
  readonly savedBoardIds = signal<Set<string>>(new Set());
  readonly isLoadingLiveWikis = signal(true);
  readonly searchTerm = signal('');
  readonly activeCategory = signal<PublicWikiCategory>(CITIES_CATEGORY);
  readonly activeSort = signal<PublicWikiSortMode>('population');
  readonly visibleWikiLimit = signal(HOME_SECTION_PAGE_SIZE);
  readonly publicWikiAutoLoading = signal(false);
  readonly mobileSectionLimits = signal<Record<string, number>>({});
  readonly mobileDiscoverLimit = signal(HOME_SECTION_PAGE_SIZE);
  readonly mobilePropertyLimit = signal(HOME_SECTION_PAGE_SIZE);
  readonly mobileFeaturedCityLimit = signal(HOME_SECTION_PAGE_SIZE);
  readonly mobileBoardsHasMore = signal(false);
  readonly mobileBoardRemoteExhausted = signal(false);
  readonly mobileDiscoverHasMore = signal(false);
  readonly mobileBoardsLoadingMore = signal(false);
  readonly mobileDiscoverLoadingMore = signal(false);
  readonly mobileAllCitiesOpen = signal(false);
  readonly directoryAutocompleteOpen = signal(false);
  readonly directoryActiveSuggestionIndex = signal(0);
  readonly isFrontPage = Boolean(this.route.snapshot.data['frontPage']);
  private readonly theme = inject(ThemeService);
  readonly welcomeArtwork = computed(() => this.theme.currentTheme() === 'dark' ? 'evening' : 'bay');
  readonly menuOpen = signal(false);
  readonly welcomeIndex = signal(-1);

  // The public search opens pages directly, without saving a signed-in home preference.
  readonly welcomeSuggestions = computed(() => {
    const query = this.searchTerm().trim();
    if (!query) return this.landingSpotlightWikis();
    return this.publicWikis()
      .map(wiki => ({ wiki, score: this.directorySuggestionScore(wiki, query) }))
      .filter(({ score }) => score < Number.MAX_SAFE_INTEGER)
      .sort((a,b) => a.score - b.score || this.titleKey(a.wiki).localeCompare(this.titleKey(b.wiki)))
      .slice(0, 4)
      .map(({ wiki }) => wiki);
  });

  openWelcomeSearch(): void {
    this.welcomeIndex.set(-1);
    this.directoryAutocompleteOpen.set(true);
  }

  welcomeKey(event: KeyboardEvent, input: HTMLInputElement): void {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      this.closeDirectoryAutocomplete();
      this.welcomeIndex.set(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.submitWelcomeSearch(input);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const count = this.welcomeSuggestions().length;
      if (!count) return;
      event.preventDefault();
      this.directoryAutocompleteOpen.set(true);
      const i = this.welcomeIndex();
      this.welcomeIndex.set(event.key === 'ArrowDown' ? (i + 1) % count : (i <= 0 ? count - 1 : i - 1));
    }
  }

  submitWelcomeSearch(input: HTMLInputElement): void {
    const selected = this.directoryAutocompleteOpen() ? this.welcomeSuggestions()[this.welcomeIndex()] : null;
    this.closeDirectoryAutocomplete();
    input.blur();
    if (selected) {
      void this.router.navigateByUrl(selected.link || '/chat');
      return;
    }
    const first = this.welcomeSuggestions()[0];
    if (first && this.searchTerm().trim() && !this.filteredWikis().length) {
      this.setCategory(this.categoryForWiki(first));
      if (!this.filteredWikis().length) this.onSearchInput(this.cityDisplayName(first));
      this.closeDirectoryAutocomplete();
    }
    this.explorePublicDirectory();
  }

  readonly isHomeRoute = signal(Boolean(this.route.snapshot.data['signedInHome']));
  readonly isDiscoverRoute = signal(Boolean(this.route.snapshot.data['discoverPage']));
  readonly isPropertiesRoute = signal(Boolean(this.route.snapshot.data['propertiesPage']));
  readonly isDirectoryRoute = signal(Boolean(this.route.snapshot.data['directoryPage']));
  readonly homeIconUrls = HOME_ICON_URLS;
  readonly mobileSelectedCitySlug = signal<string | null>('philly');
  readonly mobileSelectedUniversitySlug = signal<string | null>(null);
  readonly isSavingHomePreference = signal(false);
  readonly homePreferenceError = signal<string | null>(null);
  private pendingHomePreferences: { preferredCitySlug: string | null; preferredUniversitySlug: string | null } | null = null;
  private homePreferenceSaveQueue: Promise<void> = Promise.resolve();
  readonly homeRailState = signal<Record<string, { back: boolean; forward: boolean }>>({});
  readonly cityTemperatures = signal<Record<string, CityTemperatureReading>>({});
  readonly cityTemperatureCoordinates = signal<Record<string, CityTemperatureCoordinates>>({});
  readonly isLoadingTemperatures = signal(false);
  readonly temperatureError = signal<string | null>(null);
  readonly isProductVideoOpen = signal(false);
  readonly productVideoUrl =
    'https://firebasestorage.googleapis.com/v0/b/living-atlas-7622a.firebasestorage.app/o/videos%2FAvatar%20Video.mp4?alt=media&token=6898fe99-71fe-49dc-af66-0467e816de87';
  private readonly localTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();
  private readonly localTimePartsFormatterCache = new Map<string, Intl.DateTimeFormat>();
  private readonly localTimeHeroFormatterCache = new Map<string, Intl.DateTimeFormat>();
  private readonly timezoneFormatterCache = new Map<string, Intl.DateTimeFormat>();
  private readonly pendingTemperatureCoordinateLookups = new Map<string, Promise<CityTemperatureCoordinates | null>>();
  private mobileBoardCursor: QueryDocumentSnapshot<DocumentData> | null = null;
  private mobileDiscoverCursor: QueryDocumentSnapshot<DocumentData> | null = null;
  private mobileDiscoverUsesNewestFirstQuery = true;
  private discoverSearchLoadTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private homeRailLayoutCheckQueued = false;
  private discoverLoadSentinelElement: HTMLElement | null = null;
  private discoverLoadObserver: IntersectionObserver | null = null;
  private publicWikiLoadSentinelElement: HTMLElement | null = null;
  private publicWikiLoadObserver: IntersectionObserver | null = null;
  private mobileVideosIdleHandle: number | null = null;
  private mobileVideosFallbackTimer: ReturnType<typeof setTimeout> | null = null;

  readonly publicWikis = computed(() => this.liveWikis());

  readonly landingSpotlightWikis = computed(() => {
    const withImages = this.publicWikis().filter((wiki) => wiki.status === 'live' && Boolean(wiki.heroUrl));
    const preferredNames = ['san francisco', 'drexel university', 'tokyo'];
    const selected: PublicWikiCatalogItem[] = [];

    for (const preferredName of preferredNames) {
      const match = withImages.find(
        (wiki) => this.cityDisplayName(wiki).trim().toLowerCase() === preferredName,
      );
      if (match && !selected.includes(match)) selected.push(match);
    }

    for (const wiki of withImages) {
      if (selected.length >= 3) break;
      if (!selected.includes(wiki)) selected.push(wiki);
    }

    return selected.slice(0, 3);
  });

  readonly liveCount = computed(() => this.liveWikis().length);
  readonly allMobileBoardCards = computed(() =>
    this.mobileBoards()
      .map((board) => this.mobileCardFromBoard(board, 'board')),
  );
  readonly discoverSearchQuery = computed(() =>
    normalizeDiscoverSearchValue(this.discoverSearchTerm()),
  );
  readonly mobilePropertyBoards = computed(() =>
    this.mobileDiscoverBoards().filter((board) => isPropertyBoard(board)),
  );
  readonly mobileGeneralDiscoverBoards = computed(() =>
    this.mobileDiscoverBoards().filter((board) => !isPropertyBoard(board)),
  );
  readonly mobileBrowseBoards = computed(() =>
    this.isPropertiesRoute() ? this.mobilePropertyBoards() : this.mobileGeneralDiscoverBoards(),
  );
  readonly mobileDiscoverSearchDocuments = computed(() =>
    this.mobileBrowseBoards().map((board, ordinal) => discoverSearchDocument(board, ordinal)),
  );
  readonly mobileDiscoverFilteredBoards = computed(() => {
    const query = this.discoverSearchQuery();
    if (!query) return this.mobileBrowseBoards();
    return this.mobileDiscoverSearchDocuments()
      .map((document) => ({ document, score: discoverSearchScore(document, query) }))
      .filter((result): result is { document: DiscoverBoardSearchDocument; score: number } => result.score !== null)
      .sort((left, right) => right.score - left.score || left.document.ordinal - right.document.ordinal)
      .map((result) => result.document.board);
  });
  readonly mobileDiscoverPreviewBoards = computed(() =>
    this.mobileDiscoverFilteredBoards().slice(0, this.mobileDiscoverLimit()),
  );
  readonly mobilePropertyPreviewBoards = computed(() =>
    this.mobilePropertyBoards().slice(0, this.mobilePropertyLimit()),
  );
  readonly allMobileSavedBoardCards = computed(() => {
    const saved = this.savedBoardIds();
    if (!saved.size) {
      return [];
    }
    const boardsById = new Map<string, MobileBoard>();
    [...this.mobileDiscoverBoards(), ...this.mobileBoards()].forEach((board) => boardsById.set(board.id, board));
    return [...saved]
      .map((id) => boardsById.get(id))
      .filter((board): board is MobileBoard => !!board)
      .map((board) => this.mobileCardFromBoard(board, this.boardSongCards(board).length ? 'song' : 'board'));
  });
  readonly allMobileSongCards = computed(() =>
    this.mobileBoards()
      .filter((board) => this.boardSongCards(board).length > 0)
      .map((board) => this.mobileCardFromBoard(board, 'song')),
  );
  readonly allMobileFriendCards = computed(() =>
    this.mobileFriends()
      .map((friend) => this.mobileCardFromFriend(friend)),
  );
  readonly allMobileTripCards = computed(() =>
    this.mobileBoards()
      .filter((board) => this.isTripBoard(board))
      .map((board) => this.mobileCardFromBoard(board, 'trip')),
  );
  readonly allMobileVideoCards = computed(() =>
    this.mobileVideos().map((video) => ({
      id: video.id,
      title: video.sourceTitle,
      chip: video.videoKind === 'trailer' ? $localize`Board trailer` : $localize`Full video`,
      icon: 'smart_display',
      accent: '#365f52',
      link: '/videos',
      imageUrl: video.posterUrl || undefined,
      imageAlt: video.sourceTitle,
    })),
  );
  readonly mobileSections = computed<MobileHomeSection[]>(() => {
    const savedCards = this.allMobileSavedBoardCards();
    const boardCards = this.allMobileBoardCards();
    const songCards = this.allMobileSongCards();
    const friendCards = this.allMobileFriendCards();
    const tripCards = this.allMobileTripCards();
    const videoCards = this.allMobileVideoCards();

    return [
      ...(savedCards.length
        ? [{
            id: 'saved',
            label: $localize`Saved Boards`,
            icon: 'bookmark',
            addLabel: $localize`Discover boards`,
            addLink: '/home',
            cards: savedCards.slice(0, this.mobileSectionLimit('saved')),
            totalCount: savedCards.length,
          }]
        : []),
      {
        id: 'boards',
        label: $localize`My Boards`,
        icon: 'dashboard_customize',
        iconImageUrl: HOME_ICON_URLS.boards,
        addLabel: $localize`Add board`,
        addLink: '/boards',
        cards: boardCards.slice(0, this.mobileSectionLimit('boards')),
        totalCount: boardCards.length,
      },
      {
        id: 'songs',
        label: $localize`My Songs`,
        icon: 'music_note',
        iconImageUrl: HOME_ICON_URLS.songs,
        addLabel: $localize`Add song`,
        addLink: '/songs',
        cards: songCards.slice(0, this.mobileSectionLimit('songs')),
        totalCount: songCards.length,
      },
      {
        id: 'videos',
        label: $localize`My Videos`,
        icon: 'video_library',
        addLabel: $localize`My Videos`,
        addLink: '/videos',
        cards: videoCards.slice(0, this.mobileSectionLimit('videos')),
        totalCount: videoCards.length,
      },
      {
        id: 'friends',
        label: $localize`My Friends`,
        icon: 'group',
        addLabel: $localize`Add friend`,
        addLink: '/friends',
        cards: friendCards.slice(0, this.mobileSectionLimit('friends')),
        totalCount: friendCards.length,
      },
      {
        id: 'trips',
        label: $localize`My Trips`,
        icon: 'map',
        iconImageUrl: HOME_ICON_URLS.trips,
        addLabel: $localize`Add trip`,
        addLink: '/trips',
        cards: tripCards.slice(0, this.mobileSectionLimit('trips')),
        totalCount: tripCards.length,
      },
    ];
  });
  readonly mobileCitySortOptions = MOBILE_CITY_SORTS;

  readonly categories = computed(() => [...PUBLIC_WIKI_CATEGORIES]);

  categoryLabel(category: PublicWikiCategory): string {
    if (category === CITIES_CATEGORY) return $localize`Cities`;
    if (category === UNIVERSITIES_CATEGORY) return $localize`Universities`;
    return $localize`Others`;
  }

  activeCategoryTitle(): string {
    if (this.activeCategory() === CITIES_CATEGORY) return $localize`City LivingWiki pages`;
    if (this.activeCategory() === UNIVERSITIES_CATEGORY) return $localize`U.S. college & university LivingWiki pages`;
    return $localize`Public LivingWiki pages`;
  }
  readonly sortOptions = computed(() => [...PUBLIC_WIKI_SORTS]);
  readonly isTemperatureSort = computed(() => this.activeCategory() === CITIES_CATEGORY && this.activeSort() === 'temp');
  readonly isTimeSort = computed(() => this.activeCategory() === CITIES_CATEGORY && this.activeSort() === 'time');
  readonly isPopulationSort = computed(() => this.activeCategory() === CITIES_CATEGORY && this.activeSort() === 'population');
  readonly isDensitySort = computed(() => this.activeCategory() === CITIES_CATEGORY && this.activeSort() === 'density');
  readonly isOthersCategory = computed(() => this.activeCategory() === OTHERS_CATEGORY);
  readonly isUniversitiesCategory = computed(() => this.activeCategory() === UNIVERSITIES_CATEGORY);
  readonly mobileCityWikis = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const cityWikis = this.publicWikis().filter((wiki) => {
      if (this.categoryForWiki(wiki) !== CITIES_CATEGORY) {
        return false;
      }
      if (!term) {
        return true;
      }
      return [
        wiki.title,
        wiki.subtitle,
        wiki.description,
        wiki.countryLabel ?? '',
        this.globalRegionForWiki(wiki),
      ].join(' ').toLowerCase().includes(term);
    });
    return this.sortWikis(cityWikis);
  });
  readonly mobileDirectoryWikis = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const category = this.activeCategory() === UNIVERSITIES_CATEGORY
      ? UNIVERSITIES_CATEGORY
      : CITIES_CATEGORY;
    const wikis = this.publicWikis().filter((wiki) => {
      if (this.categoryForWiki(wiki) !== category) {
        return false;
      }
      if (!term) {
        return true;
      }
      return [
        wiki.title,
        wiki.subtitle,
        wiki.description,
        wiki.countryLabel ?? '',
        wiki.universityCity ?? '',
        wiki.universityState ?? '',
        this.globalRegionForWiki(wiki),
      ].join(' ').toLowerCase().includes(term);
    });
    return this.sortWikis(wikis);
  });
  readonly mobileFeaturedWikis = computed(() =>
    this.mobileDirectoryWikis().slice(0, this.mobileFeaturedCityLimit()),
  );
  readonly hasMoreMobileFeaturedWikis = computed(() =>
    this.mobileFeaturedWikis().length < this.mobileDirectoryWikis().length,
  );
  readonly mobileDirectoryIsUniversities = computed(() => this.activeCategory() === UNIVERSITIES_CATEGORY);
  readonly mobileDirectorySearchPlaceholder = computed(() =>
    this.mobileDirectoryIsUniversities()
      ? $localize`Search universities by name, city, or state...`
      : $localize`Search cities by name, country, or region...`,
  );
  readonly hasMoreMobileDiscoverBoards = computed(() =>
    this.mobileDiscoverPreviewBoards().length < this.mobileDiscoverFilteredBoards().length
      || this.mobileDiscoverHasMore(),
  );
  readonly hasMoreMobilePropertyBoards = computed(() =>
    this.mobilePropertyPreviewBoards().length < this.mobilePropertyBoards().length
      || this.mobileDiscoverHasMore(),
  );
  readonly mobileSelectedCity = computed(() => {
    const cityWikis = this.publicWikis().filter((wiki) => this.categoryForWiki(wiki) === CITIES_CATEGORY);
    const selectedSlug = this.mobileSelectedCitySlug();
    return (
      cityWikis.find((wiki) => wiki.slug === selectedSlug) ??
      cityWikis.find((wiki) => this.cityNameKey(wiki) === 'philadelphia' || wiki.slug === 'philly') ??
      cityWikis[0] ??
      null
    );
  });
  readonly mobileSelectedCityLink = computed(() => this.mobileSelectedCity()?.link ?? '/chat/philly');
  readonly mobileSelectedCityName = computed(() => {
    const city = this.mobileSelectedCity();
    return city ? this.cityDisplayName(city) : $localize`Pick your city`;
  });
  readonly mobileSelectedUniversity = computed(() => {
    const selectedSlug = this.mobileSelectedUniversitySlug();
    if (!selectedSlug) return null;
    return this.publicWikis().find((wiki) =>
      this.categoryForWiki(wiki) === UNIVERSITIES_CATEGORY && wiki.slug === selectedSlug,
    ) ?? null;
  });
  readonly mobileDirectoryPreference = computed(() =>
    this.mobileDirectoryIsUniversities() ? this.mobileSelectedUniversity() : this.mobileSelectedCity(),
  );
  readonly mobileDirectoryPreferenceName = computed(() => {
    const selected = this.mobileDirectoryPreference();
    if (selected) return this.cityDisplayName(selected);
    return this.mobileDirectoryIsUniversities() ? $localize`Choose a university` : $localize`Choose a city`;
  });
  readonly mobileDirectoryPreferenceLink = computed(() => this.mobileDirectoryPreference()?.link ?? null);
  readonly directorySuggestions = computed(() => {
    const query = this.searchTerm().trim();
    if (!query) return [];
    const category = this.mobileDirectoryIsUniversities() ? UNIVERSITIES_CATEGORY : CITIES_CATEGORY;
    return this.publicWikis()
      .filter((wiki) => this.categoryForWiki(wiki) === category)
      .map((wiki) => ({ wiki, score: this.directorySuggestionScore(wiki, query) }))
      .filter((candidate) => candidate.score < Number.MAX_SAFE_INTEGER)
      .sort((left, right) => left.score - right.score || this.titleKey(left.wiki).localeCompare(this.titleKey(right.wiki)))
      .slice(0, 2)
      .map((candidate) => candidate.wiki);
  });

  readonly hasPaidPricingPlan = computed(() => {
    const profile = this.authService.profile();
    const plan = (profile?.pricingPlan || profile?.businessPlan || '').trim().toLowerCase();
    const status = (profile?.subscriptionStatus || '').trim().toLowerCase();
    const hasSubscriptionId = Boolean(profile?.stripeSubscriptionId?.trim());
    const hasPaidPlanName = Boolean(plan) && !['free', 'none', 'reader', 'trial'].includes(plan);
    const activeStatus = !status || ['active', 'trialing', 'paid'].includes(status);
    return (hasPaidPlanName || hasSubscriptionId) && activeStatus;
  });

  readonly showUpgradePrompt = computed(() => !this.hasPaidPricingPlan());

  readonly categoryCounts = computed(() =>
    this.categories().reduce<Record<string, number>>((acc, cat) => {
      acc[cat] = this.publicWikis().filter((wiki) => this.categoryForWiki(wiki) === cat).length;
      return acc;
    }, {}),
  );

  readonly hasFilters = computed(
    () => this.activeCategory() !== CITIES_CATEGORY || this.searchTerm().trim().length > 0,
  );

  readonly filteredWikis = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const cat = this.activeCategory();

    const filtered = this.publicWikis().filter((wiki) => {
      const catMatch = this.categoryForWiki(wiki) === cat;
      if (!catMatch) return false;
      if (!term) return true;

      const haystack = [
        wiki.title,
        wiki.subtitle,
	        wiki.description,
	        wiki.category ?? '',
	        wiki.sources ?? '',
	        wiki.countryLabel ?? '',
	        ...(wiki.badges ?? []),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(term);
    });
    return this.sortWikis(filtered);
  });
  readonly visibleWikis = computed(() => this.filteredWikis().slice(0, this.visibleWikiLimit()));
  readonly hasMoreWikis = computed(() => this.visibleWikis().length < this.filteredWikis().length);

  async ngOnInit(): Promise<void> {
    if (await this.redirectSignedInRootToHome()) {
      return;
    }

    const requestedCategory = this.route.snapshot.queryParamMap?.get('category')?.trim().toLowerCase();
    if (requestedCategory === 'universities') {
      this.setCategory(UNIVERSITIES_CATEGORY);
    } else if (requestedCategory === 'cities') {
      this.setCategory(CITIES_CATEGORY);
    }

    await this.authService.waitForReady();
    // Properties needs only its public preview feed, not the entire atlas
    // directory, personal boards, friends, videos, or home preferences.
    if (this.isPropertiesRoute()) {
      this.loadBoardActionState();
      this.isLoadingLiveWikis.set(false);
      await this.loadMobileDiscoverBoards();
      return;
    }
    this.loadHomePreferences();
    this.positionSignedInDirectory();

    this.loadBoardActionState();
    void this.loadMobileBoards();
    void this.loadMobileDiscoverBoards();
    if (this.isSignedIn() && this.isHomeRoute()) {
      this.scheduleMobileVideosLoad();
    }
    this.scheduleMobileFriendsLoad();
    void this.handleMobileHomeHash();
    this.isLoadingLiveWikis.set(true);

	    try {
	      const atlases = await this.atlasService.listPublicAtlases();
	      const liveWikis = sortPublicAtlases(atlases).map((atlas) => ({
	        ...buildPublicWikiLiveItem(atlas),
	        countryLabel: this.atlasService.cityCountryLabel(atlas)
            ?? (atlas.university_config?.country_code === 'US' ? 'United States' : null),
	      }));
	      this.liveWikis.set(liveWikis);
      this.validateHomePreferences();
      if (this.activeSort() === 'temp') {
        void this.ensureTemperatures();
      }
    } catch {
      this.liveWikis.set([]);
    } finally {
      this.isLoadingLiveWikis.set(false);
    }
  }

  ngAfterViewChecked(): void {
    if (!this.isBrowser || !this.isHomeRoute() || this.homeRailLayoutCheckQueued) return;
    this.homeRailLayoutCheckQueued = true;
    requestAnimationFrame(() => {
      this.homeRailLayoutCheckQueued = false;
      document.querySelectorAll<HTMLElement>('[data-home-rail]').forEach((rail) => {
        const railId = rail.dataset['homeRail'];
        if (railId) this.updateHomeRailState(railId, rail);
      });
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.discoverLoadObserver?.disconnect();
    this.discoverLoadObserver = null;
    this.publicWikiLoadObserver?.disconnect();
    this.publicWikiLoadObserver = null;
    if (this.isBrowser) {
      if (this.discoverSearchLoadTimer !== null) {
        clearTimeout(this.discoverSearchLoadTimer);
      }
      if (this.mobileVideosIdleHandle !== null && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(this.mobileVideosIdleHandle);
      }
      if (this.mobileVideosFallbackTimer !== null) {
        clearTimeout(this.mobileVideosFallbackTimer);
      }
    }
  }

  @HostListener('window:hashchange')
  onWindowHashChange(): void {
    void this.handleMobileHomeHash();
  }

  displayWikiTitle(wiki: PublicWikiCatalogItem): string {
    return this.normalizeVisibleWikiTitle(wiki.title);
  }

  cityDisplayName(wiki: PublicWikiCatalogItem): string {
    return this.displayWikiTitle(wiki)
      .replace(/^Living\s*Wiki:\s*/i, '')
      .replace(/^My\s+Living\s*Wiki:\s*/i, '')
      .trim();
  }

  cityTitleKicker(wiki: PublicWikiCatalogItem): string {
    return this.categoryForWiki(wiki) === CITIES_CATEGORY ? $localize`LivingWiki city` : wiki.subtitle;
  }

  setCategory(cat: PublicWikiCategory): void {
    this.activeCategory.set(cat);
    this.visibleWikiLimit.set(HOME_SECTION_PAGE_SIZE);
    if (cat !== CITIES_CATEGORY) {
      this.activeSort.set('featured');
    } else if (this.activeSort() === 'featured') {
      this.activeSort.set('population');
    }
  }

  setHomeDirectoryCategory(category: typeof CITIES_CATEGORY | typeof UNIVERSITIES_CATEGORY): void {
    this.setCategory(category);
    this.mobileFeaturedCityLimit.set(HOME_SECTION_PAGE_SIZE);
    this.searchTerm.set('');
    this.closeDirectoryAutocomplete();
  }

  openHomeDirectory(): void {
    const category = this.mobileDirectoryIsUniversities() ? 'universities' : 'cities';
    void this.router.navigate(['/all-cities'], { queryParams: { category } });
  }

  onSearchInput(value: string): void {
    this.searchTerm.set(value);
    this.visibleWikiLimit.set(HOME_SECTION_PAGE_SIZE);
    this.mobileFeaturedCityLimit.set(HOME_SECTION_PAGE_SIZE);
    this.directoryActiveSuggestionIndex.set(0);
    this.directoryAutocompleteOpen.set(Boolean(value.trim()));
  }

  onDiscoverSearchInput(value: string): void {
    this.discoverSearchTerm.set(value);
    this.mobileDiscoverLimit.set(HOME_SECTION_PAGE_SIZE);
    this.scheduleDiscoverSearchLoad();
  }

  clearDiscoverSearch(): void {
    this.onDiscoverSearchInput('');
  }

  onDirectorySearchFocus(): void {
    if (this.searchTerm().trim()) {
      this.directoryAutocompleteOpen.set(true);
    }
  }

  onDirectorySearchBlur(): void {
    setTimeout(() => this.closeDirectoryAutocomplete(), 120);
  }

  onDirectorySearchKeydown(event: KeyboardEvent): void {
    const suggestions = this.directorySuggestions();
    if (event.key === 'Escape') {
      this.closeDirectoryAutocomplete();
      return;
    }
    if (!suggestions.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.directoryAutocompleteOpen.set(true);
      this.directoryActiveSuggestionIndex.update((index) => Math.min(index + 1, suggestions.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.directoryAutocompleteOpen.set(true);
      this.directoryActiveSuggestionIndex.update((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === 'Enter' && this.directoryAutocompleteOpen()) {
      event.preventDefault();
      const selected = suggestions[this.directoryActiveSuggestionIndex()] ?? suggestions[0];
      if (selected) void this.selectHomeDirectoryPreference(selected);
    }
  }

  async selectHomeDirectoryPreference(wiki: PublicWikiCatalogItem): Promise<void> {
    if (this.mobileDirectoryIsUniversities()) {
      this.mobileSelectedUniversitySlug.set(wiki.slug ?? null);
    } else {
      this.mobileSelectedCitySlug.set(wiki.slug ?? null);
    }
    this.searchTerm.set('');
    this.closeDirectoryAutocomplete();
    this.saveHomePreferencesLocally();
    await this.saveHomePreferencesToProfile(!this.mobileDirectoryIsUniversities());
  }

  async clearHomeDirectoryPreference(): Promise<void> {
    if (this.mobileDirectoryIsUniversities()) {
      this.mobileSelectedUniversitySlug.set(null);
    } else {
      this.mobileSelectedCitySlug.set(null);
    }
    this.saveHomePreferencesLocally();
    await this.saveHomePreferencesToProfile(!this.mobileDirectoryIsUniversities());
    setTimeout(() => this.directorySearchInput?.nativeElement.focus(), 0);
  }

  beginChangingHomeDirectoryPreference(): void {
    this.searchTerm.set('');
    this.closeDirectoryAutocomplete();
    setTimeout(() => this.directorySearchInput?.nativeElement.focus(), 0);
  }

  closeDirectoryAutocomplete(): void {
    this.directoryAutocompleteOpen.set(false);
    this.directoryActiveSuggestionIndex.set(0);
  }

  directorySuggestionMeta(wiki: PublicWikiCatalogItem): string {
    if (this.mobileDirectoryIsUniversities()) {
      return [wiki.universityCity, wiki.universityState].filter(Boolean).join(', ') || 'United States';
    }
    return wiki.countryLabel || this.globalRegionForWiki(wiki);
  }

  showMoreWikis(): void {
    this.visibleWikiLimit.update((currentLimit) => currentLimit + HOME_SECTION_PAGE_SIZE);
  }

  async onPublicWikiLoadSentinelIntersection(isIntersecting: boolean): Promise<void> {
    if (!shouldAutoLoadPublicWikis({
      isIntersecting,
      hasMore: this.hasMoreWikis(),
      loading: this.publicWikiAutoLoading(),
    })) {
      return;
    }

    this.publicWikiAutoLoading.set(true);
    try {
      this.showMoreWikis();
    } finally {
      this.publicWikiAutoLoading.set(false);
    }
    this.queuePublicWikiLoadIfSentinelStillNearViewport();
  }

  clearFilters(): void {
    this.activeCategory.set(CITIES_CATEGORY);
    this.searchTerm.set('');
    this.activeSort.set('population');
  }

  setSort(mode: PublicWikiVisibleSortMode): void {
    this.activeSort.set(mode);
    if (mode === 'temp') {
      void this.ensureTemperatures();
    }
  }

  setMobileSort(mode: MobileCitySortMode): void {
    this.activeCategory.set(CITIES_CATEGORY);
    this.setSort(mode);
  }

  private async handleMobileHomeHash(): Promise<void> {
    if (!this.isBrowser) {
      return;
    }

    const hash = window.location.hash;
    if (!hash.startsWith('#mobile-')) {
      return;
    }

    await this.authService.waitForReady();
    if (!this.isSignedIn()) {
      return;
    }

    const targetId = decodeURIComponent(hash.slice(1));
    const scrollToTarget = () => this.scrollHomeTargetIntoView(targetId);

    if (window.location.pathname !== '/home') {
      await this.router.navigate(['/home'], { replaceUrl: true });
      setTimeout(scrollToTarget, 0);
      return;
    }

    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
    requestAnimationFrame(scrollToTarget);
  }

  explorePublicDirectory(): void {
    if (!this.isBrowser) return;
    document.getElementById('public-directory')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  private scrollHomeTargetIntoView(targetId: string): void {
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private positionSignedInDirectory(): void {
    if (!this.isBrowser || !this.isSignedIn() || !this.isDirectoryRoute() || window.location.hash) return;
    requestAnimationFrame(() => {
      document.getElementById('public-directory')?.scrollIntoView({ behavior: 'auto', block: 'start' });
    });
  }

  private homeRailElement(railId: string): HTMLElement | null {
    if (!this.isBrowser) return null;
    return document.querySelector<HTMLElement>(`[data-home-rail="${railId}"]`);
  }

  private homeRailNeedsMore(railId: string): boolean {
    const rail = this.homeRailElement(railId);
    if (!rail) return false;
    return rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - Math.max(48, rail.clientWidth * 0.12);
  }

  private moveHomeRail(railId: string, direction: -1 | 1): void {
    if (!this.isBrowser) return;
    requestAnimationFrame(() => {
      const rail = this.homeRailElement(railId);
      if (!rail) return;
      const card = rail.querySelector<HTMLElement>('.mobile-icon-tile, .mobile-content-card, .mobile-city-card');
      const gap = Number.parseFloat(getComputedStyle(rail).columnGap || getComputedStyle(rail).gap || '0') || 0;
      const cardStep = (card?.getBoundingClientRect().width ?? rail.clientWidth * 0.75) + gap;
      const visibleCards = Math.max(1, Math.floor((rail.clientWidth + gap) / cardStep));
      rail.scrollBy({ left: direction * cardStep * visibleCards, behavior: 'smooth' });
      setTimeout(() => this.updateHomeRailState(railId, rail), 420);
    });
  }

  private updateHomeRailState(railId: string, rail: HTMLElement): void {
    const next = {
      back: rail.scrollLeft > 8,
      forward: rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 8,
    };
    const current = this.homeRailState()[railId];
    if (current?.back === next.back && current?.forward === next.forward) return;
    this.homeRailState.update((state) => ({ ...state, [railId]: next }));
  }

  private async redirectSignedInRootToHome(): Promise<boolean> {
    if (!this.isBrowser || this.route.snapshot.routeConfig?.path !== '') {
      return false;
    }

    await this.authService.waitForReady();
    if (!this.isSignedIn()) {
      return false;
    }

    const hash = window.location.hash;
    await this.router.navigate(['/home'], { replaceUrl: true });
    if (hash.startsWith('#mobile-')) {
      const targetId = decodeURIComponent(hash.slice(1));
      setTimeout(() => this.scrollHomeTargetIntoView(targetId), 0);
    }
    return true;
  }

  toggleMobileAllCities(): void {
    const willOpen = !this.mobileAllCitiesOpen();
    this.mobileAllCitiesOpen.set(willOpen);
    if (willOpen) {
      this.openAllCities();
    }
  }

  openAllCities(): void {
    this.mobileAllCitiesOpen.set(true);
    this.activeCategory.set(CITIES_CATEGORY);
    if (this.activeSort() === 'temp') {
      void this.ensureTemperatures();
    }
    void this.router.navigate(['/all-cities']);
  }

  showSignedInHome(): void {
    if (!this.isSignedIn()) {
      return;
    }
    this.mobileAllCitiesOpen.set(false);
    void this.router.navigate(['/home']);
  }

  selectMobileCity(wiki: PublicWikiCatalogItem): void {
    this.mobileSelectedCitySlug.set(wiki.slug ?? null);
    this.mobileAllCitiesOpen.set(false);
    this.saveHomePreferencesLocally();
    void this.saveHomePreferencesToProfile(true);
  }

  mobileSectionAddLink(section: MobileHomeSection): string {
    return section.addLink === '/chat/philly' ? this.mobileSelectedCityLink() : section.addLink;
  }

  mobileCardLink(card: MobileHomeCard): string {
    return card.link === '/chat/philly' ? this.mobileSelectedCityLink() : card.link;
  }

  mobileSectionViewAllLink(section: MobileHomeSection): string | null {
    if (section.id === 'boards') return '/boards';
    if (section.id === 'songs') return '/songs';
    if (section.id === 'videos') return '/videos';
    if (section.id === 'friends') return '/friends';
    if (section.id === 'trips') return '/trips';
    return null;
  }

  homeRailCanGoBack(railId: string): boolean {
    return this.homeRailState()[railId]?.back ?? false;
  }

  homeRailCanGoForward(railId: string, hasMore = false, itemCount = 0): boolean {
    const state = this.homeRailState()[railId];
    return state ? state.forward || hasMore : hasMore || itemCount > 1;
  }

  onHomeRailScroll(railId: string, event: Event): void {
    this.updateHomeRailState(railId, event.currentTarget as HTMLElement);
  }

  async moveDiscoverRail(direction: -1 | 1): Promise<void> {
    if (direction > 0 && this.homeRailNeedsMore('discover') && this.hasMoreMobileDiscoverBoards()) {
      await this.showMoreMobileDiscoverBoards();
    }
    this.moveHomeRail('discover', direction);
  }

  async movePropertyRail(direction: -1 | 1): Promise<void> {
    if (direction > 0 && this.homeRailNeedsMore('properties') && this.hasMoreMobilePropertyBoards()) {
      await this.showMoreMobilePropertyBoards();
    }
    this.moveHomeRail('properties', direction);
  }

  async moveDirectoryRail(direction: -1 | 1): Promise<void> {
    if (direction > 0 && this.homeRailNeedsMore('directory') && this.hasMoreMobileFeaturedWikis()) {
      this.showMoreMobileFeaturedWikis();
    }
    this.moveHomeRail('directory', direction);
  }

  async moveSectionRail(section: MobileHomeSection, direction: -1 | 1): Promise<void> {
    const railId = `section-${section.id}`;
    if (direction > 0 && this.homeRailNeedsMore(railId) && this.hasMoreMobileSection(section)) {
      await this.showMoreMobileSection(section);
    }
    this.moveHomeRail(railId, direction);
  }

  hasMoreMobileSection(section: MobileHomeSection): boolean {
    if (section.totalCount > section.cards.length) {
      return true;
    }
    if (section.id === 'saved') {
      return this.savedBoardIds().size > section.totalCount
        && (this.mobileBoardsHasMore() || this.mobileDiscoverHasMore());
    }
    return ['boards', 'songs', 'trips'].includes(section.id) && this.mobileBoardsHasMore();
  }

  isMobileSectionLoading(section: MobileHomeSection): boolean {
    if (section.id === 'saved') {
      return this.mobileBoardsLoadingMore() || this.mobileDiscoverLoadingMore();
    }
    return ['boards', 'songs', 'trips'].includes(section.id) && this.mobileBoardsLoadingMore();
  }

  async showMoreMobileSection(section: MobileHomeSection): Promise<void> {
    if (this.isMobileSectionLoading(section)) return;
    const nextLimit = this.mobileSectionLimit(section.id) + HOME_SECTION_PAGE_SIZE;
    this.mobileSectionLimits.update((limits) => ({ ...limits, [section.id]: nextLimit }));

    while (
      this.mobileSectionFullCardCount(section.id) < nextLimit
      && !this.mobileBoardRemoteExhausted()
    ) {
      if (section.id === 'saved') {
        const canLoadBoards = this.mobileBoardsHasMore();
        const canLoadDiscover = this.mobileDiscoverHasMore();
        if (!canLoadBoards && !canLoadDiscover) break;
        if (canLoadBoards) await this.fetchNextMobileBoardPage(this.authService.uid());
        if (canLoadDiscover) await this.fetchNextMobileDiscoverPage(this.authService.uid());
        continue;
      }
      if (!['boards', 'songs', 'trips'].includes(section.id) || !this.mobileBoardsHasMore()) {
        break;
      }
      await this.fetchNextMobileBoardPage(this.authService.uid());
    }
  }

  async showMoreMobileDiscoverBoards(): Promise<void> {
    if (this.mobileDiscoverLoading() || this.mobileDiscoverLoadingMore()) return;
    const currentLimit = this.mobileDiscoverLimit();
    const nextLimit = this.mobileDiscoverFilteredBoards().length < currentLimit
      ? currentLimit
      : currentLimit + HOME_SECTION_PAGE_SIZE;
    this.mobileDiscoverLimit.set(nextLimit);
    while (this.mobileDiscoverFilteredBoards().length < nextLimit && this.mobileDiscoverHasMore()) {
      const fetched = await this.fetchNextMobileDiscoverPage(
        this.authService.uid(),
        this.discoverSearchQuery() ? DISCOVER_SEARCH_QUERY_PAGE_SIZE : HOME_BOARD_QUERY_PAGE_SIZE,
      );
      if (!fetched) break;
    }
  }

  async showMoreMobilePropertyBoards(): Promise<void> {
    if (this.mobileDiscoverLoadingMore()) return;
    const currentLimit = this.mobilePropertyLimit();
    const nextLimit = this.mobilePropertyBoards().length < currentLimit
      ? currentLimit
      : currentLimit + HOME_SECTION_PAGE_SIZE;
    this.mobilePropertyLimit.set(nextLimit);
    while (this.mobilePropertyBoards().length < nextLimit && this.mobileDiscoverHasMore()) {
      const fetched = await this.fetchNextMobileDiscoverPage(
        this.authService.uid(),
        HOME_BOARD_QUERY_PAGE_SIZE,
      );
      if (!fetched) break;
    }
  }

  private scheduleDiscoverSearchLoad(): void {
    if (!this.isBrowser || this.destroyed) return;
    if (this.discoverSearchLoadTimer !== null) clearTimeout(this.discoverSearchLoadTimer);
    this.discoverSearchLoadTimer = null;
    if (!this.discoverSearchQuery()) return;
    this.discoverSearchLoadTimer = setTimeout(() => {
      this.discoverSearchLoadTimer = null;
      void this.ensureDiscoverSearchResults();
    }, DISCOVER_SEARCH_DEBOUNCE_MS);
  }

  private async ensureDiscoverSearchResults(): Promise<void> {
    const queryAtStart = this.discoverSearchQuery();
    if (!queryAtStart || this.mobileDiscoverLoading()) return;
    while (
      !this.destroyed
      && this.discoverSearchQuery() === queryAtStart
      && this.mobileDiscoverFilteredBoards().length < this.mobileDiscoverLimit()
      && this.mobileDiscoverHasMore()
    ) {
      const fetched = await this.fetchNextMobileDiscoverPage(
        this.authService.uid(),
        DISCOVER_SEARCH_QUERY_PAGE_SIZE,
      );
      if (!fetched) {
        if (this.discoverSearchQuery() === queryAtStart && this.mobileDiscoverHasMore()) {
          this.scheduleDiscoverSearchLoad();
        }
        break;
      }
    }
  }

  async onDiscoverLoadSentinelIntersection(isIntersecting: boolean): Promise<void> {
    if (!shouldAutoLoadDiscoverBoards({
      isDiscoverRoute: this.isDiscoverRoute(),
      isPropertiesRoute: this.isPropertiesRoute(),
      isIntersecting,
      hasMore: this.hasMoreMobileDiscoverBoards(),
      loading: this.mobileDiscoverLoading() || this.mobileDiscoverLoadingMore(),
    })) {
      return;
    }
    await this.showMoreMobileDiscoverBoards();
    this.queueDiscoverLoadIfSentinelStillNearViewport();
  }

  private observeDiscoverLoadSentinel(): void {
    this.discoverLoadObserver?.disconnect();
    this.discoverLoadObserver = null;
    if (
      !this.isBrowser
      || (!this.isDiscoverRoute() && !this.isPropertiesRoute())
      || !this.discoverLoadSentinelElement
    ) {
      return;
    }
    this.discoverLoadObserver = new IntersectionObserver((entries) => {
      void this.onDiscoverLoadSentinelIntersection(entries.some((entry) => entry.isIntersecting));
    }, {
      root: null,
      rootMargin: `${DISCOVER_AUTOLOAD_ROOT_MARGIN_PX}px 0px`,
      threshold: 0,
    });
    this.discoverLoadObserver.observe(this.discoverLoadSentinelElement);
  }

  private observePublicWikiLoadSentinel(): void {
    this.publicWikiLoadObserver?.disconnect();
    this.publicWikiLoadObserver = null;
    if (!this.isBrowser || !this.publicWikiLoadSentinelElement) {
      return;
    }
    this.publicWikiLoadObserver = new IntersectionObserver((entries) => {
      void this.onPublicWikiLoadSentinelIntersection(entries.some((entry) => entry.isIntersecting));
    }, {
      root: null,
      rootMargin: `${PUBLIC_WIKI_AUTOLOAD_ROOT_MARGIN_PX}px 0px`,
      threshold: 0,
    });
    this.publicWikiLoadObserver.observe(this.publicWikiLoadSentinelElement);
  }

  private queuePublicWikiLoadIfSentinelStillNearViewport(): void {
    if (!this.isBrowser || !this.publicWikiLoadSentinelElement || !this.hasMoreWikis()) {
      return;
    }
    requestAnimationFrame(() => {
      const sentinel = this.publicWikiLoadSentinelElement;
      if (!sentinel) return;
      const bounds = sentinel.getBoundingClientRect();
      const nearViewport = bounds.top <= window.innerHeight + PUBLIC_WIKI_AUTOLOAD_ROOT_MARGIN_PX
        && bounds.bottom >= -PUBLIC_WIKI_AUTOLOAD_ROOT_MARGIN_PX;
      if (nearViewport) void this.onPublicWikiLoadSentinelIntersection(true);
    });
  }

  private queueDiscoverLoadIfSentinelStillNearViewport(): void {
    if (!this.isBrowser || !this.discoverLoadSentinelElement || !this.hasMoreMobileDiscoverBoards()) {
      return;
    }
    requestAnimationFrame(() => {
      const sentinel = this.discoverLoadSentinelElement;
      if (!sentinel) return;
      const bounds = sentinel.getBoundingClientRect();
      const nearViewport = bounds.top <= window.innerHeight + DISCOVER_AUTOLOAD_ROOT_MARGIN_PX
        && bounds.bottom >= -DISCOVER_AUTOLOAD_ROOT_MARGIN_PX;
      if (nearViewport) void this.onDiscoverLoadSentinelIntersection(true);
    });
  }

  showMoreMobileFeaturedWikis(): void {
    this.mobileFeaturedCityLimit.update((currentLimit) => currentLimit + HOME_SECTION_PAGE_SIZE);
  }

  private mobileSectionLimit(sectionId: string): number {
    return this.mobileSectionLimits()[sectionId] ?? HOME_SECTION_PAGE_SIZE;
  }

  private mobileSectionFullCardCount(sectionId: string): number {
    if (sectionId === 'saved') return this.allMobileSavedBoardCards().length;
    if (sectionId === 'boards') return this.allMobileBoardCards().length;
    if (sectionId === 'songs') return this.allMobileSongCards().length;
    if (sectionId === 'friends') return this.allMobileFriendCards().length;
    if (sectionId === 'trips') return this.allMobileTripCards().length;
    if (sectionId === 'videos') return this.allMobileVideoCards().length;
    return 0;
  }

  private async loadMobileVideos(): Promise<void> {
    if (!this.isBrowser || this.mobileVideosLoading()) return;
    this.mobileVideosLoading.set(true);
    try {
      const { VideoLibraryService } = await import('../video-library/video-library.service');
      this.mobileVideos.set(await this.injector.get(VideoLibraryService).loadItems());
    } catch {
      this.mobileVideos.set([]);
    } finally {
      this.mobileVideosLoading.set(false);
    }
  }

  private scheduleMobileVideosLoad(): void {
    if (!this.isBrowser) return;

    const load = () => {
      this.mobileVideosIdleHandle = null;
      this.mobileVideosFallbackTimer = null;
      void this.loadMobileVideos();
    };

    if ('requestIdleCallback' in window) {
      this.mobileVideosIdleHandle = window.requestIdleCallback(load, { timeout: 1_500 });
      return;
    }

    this.mobileVideosFallbackTimer = setTimeout(load, 250);
  }

  private async loadMobileBoards(): Promise<void> {
    if (!this.isBrowser) {
      return;
    }

    this.mobileBoardsLoading.set(true);
    try {
      await this.authService.waitForReady();
      const uid = this.authService.uid();
      const localBoards = this.loadStoredMobileBoards(uid);
      this.mobileBoardCursor = null;
      this.mobileBoardRemoteExhausted.set(false);
      this.mobileBoardsHasMore.set(Boolean(this.firestore));
      this.mobileBoards.set(localBoards);
      await this.fetchNextMobileBoardPage(uid);
    } catch {
      this.mobileBoards.set(this.loadStoredMobileBoards(this.authService.uid()));
      this.mobileBoardsHasMore.set(false);
      this.mobileBoardRemoteExhausted.set(true);
    } finally {
      this.mobileBoardsLoading.set(false);
    }
  }

  private async fetchNextMobileBoardPage(uid: string): Promise<void> {
    if (!this.firestore || !this.mobileBoardsHasMore() || this.mobileBoardsLoadingMore()) {
      return;
    }

    this.mobileBoardsLoadingMore.set(true);
    try {
      const boardQuery = query(
        collection(this.firestore, 'boards'),
        uid ? where('owner_user_id', '==', uid) : where('visibility', '==', 'public'),
        ...(this.mobileBoardCursor ? [startAfter(this.mobileBoardCursor)] : []),
        limit(HOME_BOARD_QUERY_PAGE_SIZE),
      );
      const snapshot = await getDocs(boardQuery);
      const remoteBoards = snapshot.docs
        .map((boardDoc) => this.mobileBoardFromRecord(boardDoc.id, boardDoc.data()))
        .filter((board): board is MobileBoard => !!board);
      const boardsById = new Map(this.mobileBoards().map((board) => [board.id, board]));
      remoteBoards.forEach((board) => {
        if (!MOBILE_DEMO_BOARD_IDS.has(board.id)) boardsById.set(board.id, board);
      });
      this.mobileBoards.set(this.sortMobileBoards([...boardsById.values()]));
      this.mobileBoardCursor = snapshot.docs.at(-1) ?? this.mobileBoardCursor;
      const remoteExhausted = snapshot.docs.length < HOME_BOARD_QUERY_PAGE_SIZE;
      this.mobileBoardRemoteExhausted.set(remoteExhausted);
      this.mobileBoardsHasMore.set(
        this.mobileBoards().length > HOME_SECTION_PAGE_SIZE || !remoteExhausted,
      );
    } catch {
      this.mobileBoardsHasMore.set(false);
      this.mobileBoardRemoteExhausted.set(true);
    } finally {
      this.mobileBoardsLoadingMore.set(false);
    }
  }

  private async loadMobileDiscoverBoards(): Promise<void> {
    if (!this.isBrowser || !this.firestore) {
      this.mobileDiscoverBoards.set([]);
      return;
    }

    this.mobileDiscoverLoading.set(true);
    this.mobileDiscoverError.set(false);
    try {
      let uid = this.authService.uid();
      if (!uid || !this.restoreMobileDiscoverSessionCache(uid)) {
        await this.authService.waitForReady();
        uid = this.authService.uid();
        if (!this.restoreMobileDiscoverSessionCache(uid)) {
          this.mobileDiscoverCursor = null;
          this.mobileDiscoverUsesNewestFirstQuery = true;
          this.mobileDiscoverHasMore.set(true);
          this.mobileDiscoverBoards.set([]);
        }
      }
      // A query page can contain mostly excluded boards or another category.
      // Fill the visible category even when resuming a sparse session cache.
      while (
        !this.destroyed
        && this.mobileBrowseBoards().length < HOME_SECTION_PAGE_SIZE
        && this.mobileDiscoverHasMore()
      ) {
        const fetched = await this.fetchNextMobileDiscoverPage(uid);
        if (!fetched) break;
      }
    } catch {
      this.mobileDiscoverError.set(true);
      this.mobileDiscoverHasMore.set(false);
    } finally {
      this.mobileDiscoverLoading.set(false);
      if (this.discoverSearchQuery()) this.scheduleDiscoverSearchLoad();
      this.queueDiscoverLoadIfSentinelStillNearViewport();
    }
  }

  async retryMobileDiscoverBoards(): Promise<void> {
    if (this.mobileDiscoverLoading() || this.mobileDiscoverLoadingMore()) return;
    this.mobileDiscoverError.set(false);
    this.mobileDiscoverHasMore.set(true);
    await this.fetchNextMobileDiscoverPage(this.authService.uid());
    if (this.discoverSearchQuery()) this.scheduleDiscoverSearchLoad();
    this.queueDiscoverLoadIfSentinelStillNearViewport();
  }

  private async fetchNextMobileDiscoverPage(
    uid: string,
    pageSize = HOME_BOARD_QUERY_PAGE_SIZE,
  ): Promise<boolean> {
    const firestore = this.firestore;
    if (!firestore || !this.mobileDiscoverHasMore() || this.mobileDiscoverLoadingMore()) {
      return false;
    }

    this.mobileDiscoverLoadingMore.set(true);
    try {
      const cursor = this.mobileDiscoverCursor;
      const legacyQuery = () => query(
        collection(firestore, 'boards'),
        where('visibility', '==', 'public'),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(pageSize),
      );
      const newestFirstQuery = () => query(
        collection(firestore, 'boards'),
        where('visibility', '==', 'public'),
        orderBy('created_at_iso', 'desc'),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(pageSize),
      );
      let snapshot: QuerySnapshot<DocumentData>;
      if (this.isPropertiesRoute()) {
        // Server-maintained classification avoids scanning every full public board.
        snapshot = await getDocs(query(
          collection(firestore, 'public_board_summaries'),
          where('visibility', '==', 'public'),
          where('is_property', '==', true),
          orderBy('created_at_iso', 'desc'),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(pageSize),
        ));
      } else if (this.mobileDiscoverUsesNewestFirstQuery) {
        try {
          snapshot = await getDocs(newestFirstQuery());
        } catch (error) {
          if (!shouldFallbackDiscoverNewestFirstQuery(error, !cursor)) throw error;
          this.mobileDiscoverUsesNewestFirstQuery = false;
          snapshot = await getDocs(legacyQuery());
        }
        if (!cursor && snapshot.empty) {
          const legacySnapshot = await getDocs(legacyQuery());
          if (!legacySnapshot.empty) {
            this.mobileDiscoverUsesNewestFirstQuery = false;
            snapshot = legacySnapshot;
          }
        }
      } else {
        snapshot = await getDocs(legacyQuery());
      }
      const boards = snapshot.docs
        .map((boardDoc) => this.mobileBoardFromRecord(boardDoc.id, boardDoc.data()))
        .filter((board): board is MobileBoard => !!board)
        .filter((board) => this.shouldIncludeMobileDiscoverBoard(board, uid));
      this.mobileDiscoverBoards.update((existingBoards) => appendDiscoverBoardPage(existingBoards, boards));
      this.mobileDiscoverCursor = snapshot.docs.at(-1) ?? this.mobileDiscoverCursor;
      this.mobileDiscoverHasMore.set(snapshot.docs.length === pageSize);
      this.saveMobileDiscoverSessionCache(uid);
      return true;
    } catch {
      this.mobileDiscoverError.set(true);
      this.mobileDiscoverHasMore.set(false);
      return false;
    } finally {
      this.mobileDiscoverLoadingMore.set(false);
    }
  }

  private shouldIncludeMobileDiscoverBoard(board: MobileBoard, uid: string): boolean {
    // Properties is the public property directory, including the viewer's
    // listings. Home/Discover still recommend boards from other creators.
    return board.visibility === 'public'
      && !MOBILE_DEMO_BOARD_IDS.has(board.id)
      && (this.isPropertiesRoute() || board.ownerUserId !== uid);
  }

  private restoreMobileDiscoverSessionCache(uid: string): boolean {
    const cache = this.isPropertiesRoute() ? mobilePropertySessionCache : mobileDiscoverSessionCache;
    if (
      !uid
      || !cache
      || cache.uid !== uid
      || Date.now() - cache.cachedAt > MOBILE_DISCOVER_SESSION_CACHE_TTL_MS
    ) {
      return false;
    }
    this.mobileDiscoverBoards.set([...cache.boards]);
    this.mobileDiscoverCursor = cache.cursor;
    this.mobileDiscoverUsesNewestFirstQuery = cache.usesNewestFirstQuery;
    this.mobileDiscoverHasMore.set(cache.hasMore);
    return true;
  }

  private saveMobileDiscoverSessionCache(uid: string): void {
    const cache: MobileDiscoverSessionCache = {
      uid,
      boards: [...this.mobileDiscoverBoards()],
      cursor: this.mobileDiscoverCursor,
      usesNewestFirstQuery: this.mobileDiscoverUsesNewestFirstQuery,
      hasMore: this.mobileDiscoverHasMore(),
      cachedAt: Date.now(),
    };
    if (this.isPropertiesRoute()) mobilePropertySessionCache = cache;
    else mobileDiscoverSessionCache = cache;
  }

  toggleBoardLike(board: MobileBoard): void {
    board.likeCount = Math.max(0, board.likeCount + (this.isBoardLiked(board.id) ? -1 : 1));
    this.toggleIdSet(this.likedBoardIds, board.id);
    void httpsCallable(this.functions!, 'toggleBoardLike')({ boardId: board.id }).catch(() => 0);
    this.saveBoardActionState();
  }

  toggleBoardSave(boardId: string): void {
    this.toggleIdSet(this.savedBoardIds, boardId);
    this.saveBoardActionState();
  }

  isBoardLiked(boardId: string): boolean {
    return this.likedBoardIds().has(boardId);
  }


  isBoardSaved(boardId: string): boolean {
    return this.savedBoardIds().has(boardId);
  }

  shareBoard(board: MobileBoard): void {
    const url = location.origin + this.boardViewLink(board);
    void (navigator.share ? navigator.share({ url }) : navigator.clipboard.writeText(url));
  }

  private toggleIdSet(target: WritableSignal<Set<string>>, id: string): void {
    target.update((ids) => {
      const next = new Set(ids);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  private loadBoardActionState(): void {
    if (!this.isBrowser) {
      return;
    }
    try {
      const raw = window.localStorage.getItem(this.boardActionStorageKey());
      const data = raw ? JSON.parse(raw) as Record<string, unknown> : {};
      this.likedBoardIds.set(this.stringArraySet(data['l']));
      this.savedBoardIds.set(this.stringArraySet(data['s']));
    } catch {
      this.likedBoardIds.set(new Set());
      this.savedBoardIds.set(new Set());
    }
  }

  private saveBoardActionState(): void {
    if (!this.isBrowser) {
      return;
    }
    window.localStorage.setItem(this.boardActionStorageKey(), JSON.stringify({
      l: [...this.likedBoardIds()],
      s: [...this.savedBoardIds()],
    }));
    window.dispatchEvent(new Event('livingwiki:saved-boards-changed'));
  }

  private boardActionStorageKey(): string {
    return `${MOBILE_BOARD_ACTIONS_STORAGE_KEY}:${this.authService.uid() || 'guest'}`;
  }

  private stringArraySet(value: unknown): Set<string> {
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
  }

  private scheduleMobileFriendsLoad(): void {
    if (!this.isBrowser) return;
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(() => void this.loadMobileFriends(), { timeout: 2_000 });
      return;
    }
    setTimeout(() => void this.loadMobileFriends(), 0);
  }

  private async loadMobileFriends(): Promise<void> {
    if (!this.isBrowser || !this.functions) {
      return;
    }

    await this.authService.waitForReady();
    if (!this.authService.uid()) {
      this.mobileFriends.set([]);
      return;
    }

    this.mobileFriendsLoading.set(true);
    try {
      const callable = httpsCallable<Record<string, never>, unknown>(this.functions, 'listBoardFriends');
      const response = await callable({});
      this.mobileFriends.set(this.mobileFriendsFromResponse(response.data));
    } catch {
      this.mobileFriends.set([]);
    } finally {
      this.mobileFriendsLoading.set(false);
    }
  }

  private loadStoredMobileBoards(uid: string): MobileBoard[] {
    if (!this.isBrowser) {
      return [];
    }

    const raw = window.localStorage.getItem(MOBILE_BOARD_STORAGE_KEY);
    const boards = raw ? this.parseMobileBoards(raw) : [];
    return this.sortMobileBoards(
      boards.filter((board) => !MOBILE_DEMO_BOARD_IDS.has(board.id) && (!board.ownerUserId || board.ownerUserId === uid)),
    );
  }

  private parseMobileBoards(raw: string): MobileBoard[] {
    try {
      const value = JSON.parse(raw) as unknown;
      if (!Array.isArray(value)) {
        return [];
      }
      return value
        .map((board) => this.mobileBoardFromLocalRecord(board))
        .filter((board): board is MobileBoard => !!board);
    } catch {
      return [];
    }
  }

  private mobileBoardFromLocalRecord(value: unknown): MobileBoard | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const data = value as Record<string, unknown>;
    return this.mobileBoardFromRecord(this.stringField(data, 'id'), {
      ...data,
      owner_user_id: this.stringField(data, 'ownerUserId'),
      owner_public_slug: this.stringField(data, 'ownerPublicSlug'),
      owner_display_name: this.stringField(data, 'ownerDisplayName'),
      owner_photo_url: this.stringField(data, 'ownerPhotoUrl'),
      owner_profile_icon: this.stringField(data, 'ownerProfileIcon'),
      owner_profile_picture_type: data['ownerProfilePictureType'],
      created_at_iso: this.stringField(data, 'createdAt'),
      updated_at_iso: this.stringField(data, 'updatedAt'),
    });
  }

  private mobileBoardFromRecord(id: string, data: Record<string, unknown>): MobileBoard | null {
    const title = this.stringField(data, 'title');
    if (!id || !title) {
      return null;
    }

    const rawCards = Array.isArray(data['cards']) ? data['cards'] : [];
    const kind = data['kind'] === 'walking-tour' || data['kind'] === 'driving-tour' ? data['kind'] : 'standard';
    const visibility = isBoardVisibility(data['visibility']) ? data['visibility'] : 'private';
    const profilePictureType = data['owner_profile_picture_type'] === 'image' || data['owner_profile_picture_type'] === 'icon'
      ? data['owner_profile_picture_type']
      : null;
    const tourMeta = data['tourMeta'] && typeof data['tourMeta'] === 'object'
      ? data['tourMeta'] as Record<string, unknown>
      : {};
    const nearbyGems = data['nearbyGems'] && typeof data['nearbyGems'] === 'object'
      ? data['nearbyGems'] as Record<string, unknown>
      : {};
    return {
      id,
      kind,
      sortOrder: this.numberField(data, 'sortOrder', Number.MAX_SAFE_INTEGER),
      ownerUserId: this.stringField(data, 'owner_user_id'),
      ownerPublicSlug: this.stringField(data, 'owner_public_slug'),
      ownerDisplayName: this.stringField(data, 'owner_display_name'),
      ownerPhotoUrl: this.stringField(data, 'owner_photo_url'),
      ownerProfileIcon: this.stringField(data, 'owner_profile_icon'),
      ownerProfilePictureType: profilePictureType,
      visibility,
      title,
      description: this.stringField(data, 'description'),
      icon: this.stringField(data, 'icon') || 'dashboard_customize',
      tone: this.stringField(data, 'tone') || 'teal',
      imageUrl: boardCoverPhotoUrl(id, data),
      logoUrl: this.stringField(data, 'logoUrl'),
      likeCount: this.numberField(data, 'like_count', 0),
      isProperty: typeof data['is_property'] === 'boolean' ? data['is_property'] : undefined,
      cardCount: typeof data['card_count'] === 'number' ? Math.max(0, data['card_count']) : undefined,
      imageWebpSrcset: this.stringField(data, 'image_webp_srcset'),
      cards: rawCards
        .map((card) => this.mobileBoardCardFromRecord(card))
        .filter((card): card is MobileBoardCard => !!card),
      createdAt: this.stringField(data, 'created_at_iso') || new Date(0).toISOString(),
      updatedAt: this.stringField(data, 'updated_at_iso') || new Date(0).toISOString(),
      searchText: [
        this.stringField(data, 'summarySearchText'),
        this.stringField(data, 'search_text'),
        this.stringField(data, 'backNote'),
        this.stringField(data, 'atlasId'),
        this.stringField(tourMeta, 'locationLabel'),
        this.stringField(tourMeta, 'startAddress'),
        this.stringField(nearbyGems, 'locationLabel'),
      ].filter(Boolean).join(' '),
    };
  }

  private mobileBoardCardFromRecord(value: unknown): MobileBoardCard | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const data = value as Record<string, unknown>;
    const title = this.stringField(data, 'title');
    if (!title) {
      return null;
    }
    const tour = data['tour'] && typeof data['tour'] === 'object'
      ? data['tour'] as Record<string, unknown>
      : {};
    const shortSummary = this.stringField(data, 'shortSummary') || this.stringField(data, 'short_summary');
    const entityName = this.stringField(data, 'entityName') || this.stringField(data, 'entity_name');
    const locationText = [
      this.stringField(data, 'what3wordsAddress'),
      this.stringField(data, 'what3words_address'),
      this.stringField(data, 'googleMapsUrl'),
      this.stringField(tour, 'address'),
      this.stringField(tour, 'startAddress'),
      this.stringField(tour, 'endAddress'),
      this.stringField(tour, 'locationLabel'),
      this.stringField(tour, 'nearestPlace'),
    ].filter(Boolean).join(' ');
    const searchText = [
      this.stringField(data, 'scope'),
      this.stringField(data, 'imageContext'),
      this.stringField(data, 'merchant'),
      this.stringField(data, 'productCategory'),
      this.stringField(data, 'youtubeVideoTitle'),
      this.stringField(data, 'youtubeChannelTitle'),
      this.stringField(data, 'sourceUrl'),
      this.stringField(data, 'productUrl'),
      this.stringField(tour, 'guideScript'),
      this.stringField(tour, 'legInstruction'),
      this.stringField(tour, 'navScript'),
    ].filter(Boolean).join(' ');
    return {
      id: this.stringField(data, 'id') || title,
      title,
      subtitle: this.stringField(data, 'subtitle'),
      notes: this.stringField(data, 'notes'),
      type: this.stringField(data, 'type'),
      status: this.stringField(data, 'status'),
      imageUrl: stablePlacePhotoUrl(this.stringField(data, 'imageUrl'), data['placeId']),
      audioPreviewUrl: this.stringField(data, 'audioPreviewUrl'),
      spotifyTrackId: this.stringField(data, 'spotifyTrackId'),
      spotifyTrackUrl: this.stringField(data, 'spotifyTrackUrl'),
      spotifyUri: this.stringField(data, 'spotifyUri'),
      spotifyArtistName: this.stringField(data, 'spotifyArtistName'),
      spotifyAlbumName: this.stringField(data, 'spotifyAlbumName'),
      spotifyArtworkUrl: this.stringField(data, 'spotifyArtworkUrl'),
      tags: Array.isArray(data['tags']) ? data['tags'].filter((tag): tag is string => typeof tag === 'string') : [],
      shortSummary,
      entityName,
      locationText,
      searchText,
    };
  }

  private mobileFriendsFromResponse(value: unknown): MobileFriend[] {
    const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const friends = Array.isArray(data['friends']) ? data['friends'] : [];
    return friends
      .map((friend) => this.mobileFriendFromRecord(friend))
      .filter((friend): friend is MobileFriend => !!friend);
  }

  private mobileFriendFromRecord(value: unknown): MobileFriend | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const data = value as Record<string, unknown>;
    const userId = this.stringField(data, 'userId');
    if (!userId) {
      return null;
    }
    const email = this.stringField(data, 'email');
    return {
      userId,
      email,
      displayName: this.stringField(data, 'displayName') || email || 'LivingWiki friend',
      photoURL: this.stringField(data, 'photoURL'),
      profileIcon: this.stringField(data, 'profileIcon'),
      profilePictureType: data['profilePictureType'] === 'image' || data['profilePictureType'] === 'icon'
        ? data['profilePictureType']
        : null,
    };
  }

  private mobileCardFromBoard(board: MobileBoard, mode: 'board' | 'song' | 'trip'): MobileHomeCard {
    const songCards = mode === 'song' ? this.boardSongCards(board) : [];
    const songImage = songCards.find((card) => card.spotifyArtworkUrl || card.imageUrl);
    const title = mode === 'song' ? this.songBoardTitle(board, songCards) : board.title;
    const icon = mode === 'song' ? 'music_note' : mode === 'trip' ? this.tripBoardIcon(board) : this.boardIcon(board);
    const chip = mode === 'song'
      ? this.countLabel(songCards.length, 'song')
      : mode === 'trip'
        ? this.countLabel(board.cards.length, board.kind === 'driving-tour' ? 'stop' : 'card')
        : this.countLabel(board.cards.length, 'card');
    return {
      id: `${mode}-${board.id}`,
      title,
      chip,
      icon,
      accent: this.boardAccent(board),
      link: mode === 'song'
        ? `/songs/${encodeURIComponent(board.id)}`
        : mode === 'trip'
          ? `/trips/${encodeURIComponent(board.id)}`
          : `/boards/${encodeURIComponent(board.id)}`,
      imageUrl: songImage?.spotifyArtworkUrl || songImage?.imageUrl || board.imageUrl || board.logoUrl || this.firstBoardCardImage(board),
      imageAlt: title,
    };
  }

  private mobileCardFromFriend(friend: MobileFriend): MobileHomeCard {
    return {
      id: `friend-${friend.userId}`,
      title: friend.displayName,
      chip: $localize`Friend`,
      icon: friend.profileIcon || 'person',
      accent: '#1f6fd6',
      link: this.friendProfileLink(friend),
      imageUrl: friend.profilePictureType === 'image' ? friend.photoURL : '',
      imageAlt: friend.displayName,
    };
  }

  boardSongCards(board: MobileBoard): MobileBoardCard[] {
    return board.cards.filter((card) => this.isSongCard(card));
  }

  boardViewLink(board: MobileBoard): string {
    if (isPropertyBoard(board)) return `/boards/${board.id}`;
    return `${this.boardSongCards(board).length ? '/songs/' : this.isTripBoard(board) ? '/trips/' : '/boards/'}${board.id}`;
  }

  private isSongCard(card: MobileBoardCard): boolean {
    if (card.spotifyTrackId || card.spotifyTrackUrl || card.spotifyUri || card.audioPreviewUrl || card.spotifyArtworkUrl) {
      return true;
    }
    const text = [card.title, card.subtitle, card.notes, card.type, card.tags.join(' ')].join(' ').toLowerCase();
    return /\b(song|songs|music|album|single|track|tracks|hit|hits|singer|artist|spotify|playlist)\b/.test(text);
  }

  private isTripBoard(board: MobileBoard): boolean {
    if (board.kind === 'walking-tour' || board.kind === 'driving-tour') {
      return true;
    }
    const text = [board.title, board.description, board.cards.map((card) => `${card.title} ${card.tags.join(' ')}`).join(' ')].join(' ').toLowerCase();
    return /\b(trip|tour|travel|walk|walking|drive|driving|itinerary|route|stops|weekend)\b/.test(text);
  }

  private songBoardTitle(board: MobileBoard, songCards: MobileBoardCard[]): string {
    const firstSong = songCards[0];
    if (firstSong?.title && songCards.length === 1) {
      return firstSong.spotifyArtistName ? `${firstSong.title} · ${firstSong.spotifyArtistName}` : firstSong.title;
    }
    return board.title;
  }

  firstBoardCardImage(board: MobileBoard): string {
    return board.cards.find((card) => card.imageUrl || card.spotifyArtworkUrl)?.imageUrl
      || board.cards.find((card) => card.spotifyArtworkUrl)?.spotifyArtworkUrl
      || '';
  }

  boardIcon(board: MobileBoard): string {
    const requested = typeof board.icon === 'string'
      ? board.icon.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '')
      : '';
    const icon = requested === 'handball' ? 'sports_handball' : requested;
    if (PUBLIC_BOARD_ICON.test(icon)) return icon;
    if (board.kind === 'walking-tour') return 'directions_walk';
    if (board.kind === 'driving-tour') return 'directions_car';
    return 'dashboard_customize';
  }

  private tripBoardIcon(board: MobileBoard): string {
    return board.kind === 'driving-tour' ? 'directions_car' : board.kind === 'walking-tour' ? 'hiking' : 'map';
  }

  boardAccent(board: MobileBoard): string {
    const accents: Record<string, string> = {
      blue: '#1f6fd6',
      coral: '#c96b6b',
      green: '#3f8f5a',
      purple: '#6d5bbf',
      sky: '#2d8dbf',
      teal: '#0f766e',
      yellow: '#b7791f',
    };
    return accents[board.tone] ?? '#1f6fd6';
  }

  countLabel(count: number, label: string): string {
    return `${count} ${label}${count === 1 ? '' : 's'}`;
  }

  ownerLabel(board: MobileBoard): string {
    return board.ownerDisplayName || board.ownerPublicSlug || 'LivingWiki creator';
  }

  boardSummary(board: MobileBoard): string {
    return board.description || board.cards.slice(0, 3).map((card) => card.title).filter(Boolean).join(' · ') || 'A public LivingWiki board';
  }

  private friendProfileLink(friend: MobileFriend): string {
    const handle = this.publicHandleFromText(friend.displayName || friend.email || 'livingwiki-friend');
    return `/boards/u/${encodeURIComponent(`${handle}~${friend.userId}`)}`;
  }

  private publicHandleFromText(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/@.*$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'livingwiki-user';
  }

  private sortMobileBoards(boards: MobileBoard[]): MobileBoard[] {
    return [...boards].sort((left, right) => {
      if (left.sortOrder !== right.sortOrder) {
        return left.sortOrder - right.sortOrder;
      }
      const rightUpdated = Date.parse(right.updatedAt || right.createdAt) || 0;
      const leftUpdated = Date.parse(left.updatedAt || left.createdAt) || 0;
      return rightUpdated - leftUpdated || left.title.localeCompare(right.title);
    });
  }

  private stringField(data: Record<string, unknown> | null, key: string): string {
    const value = data?.[key];
    return typeof value === 'string' ? value.trim() : '';
  }

  private numberField(data: Record<string, unknown>, key: string, fallback: number): number {
    const value = data[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  openProductVideo(): void {
    this.isProductVideoOpen.set(true);
  }

  closeProductVideo(): void {
    this.isProductVideoOpen.set(false);
  }

  initialsFor(title: string): string {
    return title
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  }

  populationLabel(wiki: PublicWikiCatalogItem): string | null {
    if (!wiki.population) {
      return null;
    }
    const formatted = new Intl.NumberFormat(this.localeId, { maximumFractionDigits: 0 }).format(wiki.population);
    return wiki.populationYear ? `${formatted} (${wiki.populationYear})` : formatted;
  }

  populationHeroLabel(wiki: PublicWikiCatalogItem): string {
    if (!wiki.population) {
      return $localize`No population`;
    }

    return new Intl.NumberFormat(this.localeId, { maximumFractionDigits: 0 }).format(wiki.population);
  }

  populationBandBackground(): string | null {
    if (!this.isPopulationSort()) {
      return null;
    }

    return `linear-gradient(90deg, ${POPULATION_TONE.from}, ${POPULATION_TONE.via} 52%, ${POPULATION_TONE.to})`;
  }

  populationCardBackground(): string | null {
    if (!this.isPopulationSort()) {
      return null;
    }

    return `linear-gradient(180deg, ${POPULATION_TONE.surface}, rgba(255,255,255,0.025) 48%, var(--surface) 100%)`;
  }

  populationBorderColor(): string | null {
    return this.isPopulationSort() ? POPULATION_TONE.border : null;
  }

  densityLabel(wiki: PublicWikiCatalogItem): string | null {
    const density = this.populationDensityForWiki(wiki);
    if (density === null) {
      return null;
    }

    return new Intl.NumberFormat(this.localeId, { maximumFractionDigits: 0 }).format(density);
  }

  densityHeroLabel(wiki: PublicWikiCatalogItem): string {
    return this.densityLabel(wiki) ?? $localize`Density needed`;
  }

  cityStickerAttributes(wiki: PublicWikiCatalogItem): PublicWikiStickerAttribute[] {
    const stickers: PublicWikiStickerAttribute[] = [];
    const addSticker = (sticker: PublicWikiStickerAttribute) => {
      if (!stickers.some((existing) => existing.id === sticker.id)) {
        stickers.push(sticker);
      }
    };

    const region = this.globalRegionForWiki(wiki);
    const country = wiki.countryLabel?.trim();
    if (country || region !== 'Other') {
      addSticker({
        id: 'region',
        label: region === 'Other' ? $localize`Place` : region,
        value: country || region,
        caption: $localize`Region`,
        icon: 'public',
        palette: 'sky',
      });
    }

    if (wiki.population) {
      addSticker({
        id: 'population',
        label: $localize`Population`,
        value: this.formatCompactNumber(wiki.population),
        caption: wiki.populationYear ? $localize`${wiki.populationYear}:year: estimate` : $localize`Latest estimate`,
        icon: 'groups',
        palette: 'coral',
      });
    }

    const density = this.populationDensityForWiki(wiki);
    if (density !== null) {
      addSticker({
        id: 'density',
        label: $localize`Density`,
        value: this.formatCompactNumber(density),
        caption: $localize`/km²`,
        captionIcon: 'groups',
        icon: 'groups',
        palette: 'yellow',
      });
    }

    const localTime = this.localTimeLabel(wiki);
    if (localTime) {
      addSticker({
        id: 'time',
        label: $localize`Local time`,
        value: localTime,
        caption: wiki.timezone ? this.shortTimezone(wiki.timezone) : $localize`Timezone`,
        icon: this.timeIcon(wiki),
        palette: 'purple',
      });
    }

    const temp = this.temperatureLabel(wiki);
    if (temp) {
      addSticker({
        id: 'temperature',
        label: $localize`Weather`,
        value: temp,
        caption: this.temperatureAssistiveLabel(wiki),
        icon: 'partly_cloudy_day',
        palette: 'blue',
      });
    }

    if (wiki.areaKm2) {
      addSticker({
        id: 'area',
        label: $localize`Area`,
        value: `${this.formatCompactNumber(wiki.areaKm2)} km²`,
        caption: $localize`Mapped area`,
        icon: 'map',
        palette: 'green',
      });
    }

    if (this.coordinatePair(wiki)) {
      addSticker({
        id: 'map',
        label: $localize`Map`,
        value: $localize`Located`,
        caption: $localize`Coordinates attached`,
        icon: 'explore',
        palette: 'teal',
      });
    }

    const priority =
      this.activeSort() === 'temp'
        ? ['region', 'temperature', 'time', 'population', 'density', 'area', 'map']
        : this.activeSort() === 'density'
          ? ['region', 'density', 'population', 'time', 'area', 'map']
          : this.activeSort() === 'time'
            ? ['region', 'time', 'population', 'density', 'map']
            : ['region', 'population', 'density', 'time', 'temperature', 'area', 'map'];

    return stickers
      .sort((left, right) => priority.indexOf(left.id) - priority.indexOf(right.id))
      .slice(0, 4);
  }

  cityFeelingStickers(wiki: PublicWikiCatalogItem): PublicWikiFeelingSticker[] {
    const options: PublicWikiFeelingSticker[] = [
      { label: $localize`Food`, icon: 'restaurant', palette: 'coral' },
      { label: $localize`Parks`, icon: 'park', palette: 'green' },
      { label: $localize`Transit`, icon: 'directions_transit', palette: 'blue' },
      { label: $localize`Markets`, icon: 'storefront', palette: 'yellow' },
      { label: $localize`Music`, icon: 'music_note', palette: 'purple' },
      { label: $localize`Art`, icon: 'palette', palette: 'teal' },
      { label: $localize`Water`, icon: 'waves', palette: 'sky' },
      { label: $localize`Homes`, icon: 'home_work', palette: 'coral' },
      { label: $localize`Schools`, icon: 'school', palette: 'blue' },
      { label: $localize`Jobs`, icon: 'work', palette: 'green' },
    ];
    let seed = 0;
    const source = `${this.cityNameKey(wiki)}-${wiki.countryLabel ?? ''}`;
    for (let i = 0; i < source.length; i++) {
      seed = (seed * 33 + source.charCodeAt(i)) % 7919;
    }
    return [...options]
      .sort((left, right) => ((seed + left.label.charCodeAt(0) * 13) % 97) - ((seed + right.label.charCodeAt(0) * 13) % 97))
      .slice(0, 2);
  }

  densityBandBackground(wiki: PublicWikiCatalogItem): string | null {
    if (!this.isDensitySort()) {
      return null;
    }

    const tone = this.densityTone(wiki);
    return `linear-gradient(90deg, ${tone.from}, ${tone.via} 52%, ${tone.to})`;
  }

  densityCardBackground(wiki: PublicWikiCatalogItem): string | null {
    if (!this.isDensitySort()) {
      return null;
    }

    const tone = this.densityTone(wiki);
    return `linear-gradient(180deg, ${tone.surface}, rgba(255,255,255,0.025) 48%, var(--surface) 100%)`;
  }

  densityBorderColor(wiki: PublicWikiCatalogItem): string | null {
    return this.isDensitySort() ? this.densityTone(wiki).border : null;
  }

  showRankBadge(): boolean {
    return this.activeCategory() === CITIES_CATEGORY && ['population', 'density', 'time', 'temp'].includes(this.activeSort());
  }

  localTimeLabel(wiki: PublicWikiCatalogItem): string | null {
    const timezone = wiki.timezone?.trim();
    if (!timezone) {
      return null;
    }

    try {
      return this.localTimeFormatter(timezone).format(new Date());
    } catch {
      return null;
    }
  }

  temperatureLabel(wiki: PublicWikiCatalogItem): string | null {
    const reading = this.temperatureForWiki(wiki);
    if (reading) {
      return `${Math.round(reading.fahrenheit)}°F`;
    }

    if (this.activeSort() !== 'temp') {
      return null;
    }

    if (!this.coordinatePair(wiki)) {
      return $localize`Unavailable`;
    }

    return this.isLoadingTemperatures() ? $localize`Loading` : null;
  }

  temperatureHeroLabel(wiki: PublicWikiCatalogItem): string {
    return this.temperatureLabel(wiki) ?? $localize`No temp`;
  }

  temperatureAssistiveLabel(wiki: PublicWikiCatalogItem): string {
    const reading = this.temperatureForWiki(wiki);
    if (reading) {
      return $localize`Current temperature`;
    }

    if (!this.coordinatePair(wiki)) {
      return $localize`Temperature unavailable`;
    }

    return this.isLoadingTemperatures() ? $localize`Loading current temperature` : $localize`Temperature pending`;
  }

  temperatureBandBackground(wiki: PublicWikiCatalogItem): string | null {
    if (!this.isTemperatureSort()) {
      return null;
    }

    const tone = this.temperatureTone(wiki);
    return `linear-gradient(90deg, ${tone.from}, ${tone.via} 52%, ${tone.to})`;
  }

  temperatureCardBackground(wiki: PublicWikiCatalogItem): string | null {
    if (!this.isTemperatureSort()) {
      return null;
    }

    const tone = this.temperatureTone(wiki);
    return `linear-gradient(180deg, ${tone.surface}, rgba(255,255,255,0.025) 48%, var(--surface) 100%)`;
  }

  temperatureBorderColor(wiki: PublicWikiCatalogItem): string | null {
    return this.isTemperatureSort() ? this.temperatureTone(wiki).border : null;
  }

  timeHeroLabel(wiki: PublicWikiCatalogItem): string {
    const timezone = wiki.timezone?.trim();
    if (!timezone) {
      return $localize`No time`;
    }

    try {
      return this.localTimeHeroFormatter(timezone).format(new Date());
    } catch {
      return $localize`No time`;
    }
  }

  timeZoneLabel(wiki: PublicWikiCatalogItem): string {
    const timezone = wiki.timezone?.trim();
    if (!timezone) {
      return '';
    }

    try {
      const parts = this.timezoneFormatter(timezone).formatToParts(new Date());
      return parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
    } catch {
      return '';
    }
  }

  timeIcon(wiki: PublicWikiCatalogItem): string {
    return this.timeTone(wiki).icon;
  }

  timeIconColor(wiki: PublicWikiCatalogItem): string {
    return this.timeTone(wiki).iconColor;
  }

  timeBandBackground(wiki: PublicWikiCatalogItem): string | null {
    if (!this.isTimeSort()) {
      return null;
    }

    const tone = this.timeTone(wiki);
    return `linear-gradient(90deg, ${tone.from}, ${tone.via} 52%, ${tone.to})`;
  }

  timeCardBackground(wiki: PublicWikiCatalogItem): string | null {
    if (!this.isTimeSort()) {
      return null;
    }

    const tone = this.timeTone(wiki);
    return `linear-gradient(180deg, ${tone.surface}, rgba(255,255,255,0.025) 48%, var(--surface) 100%)`;
  }

  timeBorderColor(wiki: PublicWikiCatalogItem): string | null {
    return this.isTimeSort() ? this.timeTone(wiki).border : null;
  }

  temperatureStatusLabel(): string | null {
    if (this.activeSort() !== 'temp') {
      return null;
    }

    if (this.isLoadingTemperatures()) {
      return $localize`Fetching current temps`;
    }

    const loadedCount = Object.keys(this.cityTemperatures()).length;
    const totalCount = this.cityTemperatureTotalCount();
    if (loadedCount > 0 && totalCount > 0) {
      return loadedCount >= totalCount
        ? $localize`All city temps loaded`
        : $localize`${loadedCount}:loadedCount:/${totalCount}:totalCount: temps loaded`;
    }

    return this.temperatureError();
  }

  categoryForWiki(wiki: PublicWikiCatalogItem): PublicWikiCategory {
    if (wiki.category === 'Cities & Regions') return CITIES_CATEGORY;
    if (wiki.category === 'Universities') return UNIVERSITIES_CATEGORY;
    return OTHERS_CATEGORY;
  }

  private sortWikis(wikis: PublicWikiCatalogItem[]): PublicWikiCatalogItem[] {
    const sorted = [...wikis];
    switch (this.activeSort()) {
      case 'az':
        return sorted.sort((a, b) => this.titleKey(a).localeCompare(this.titleKey(b)));
      case 'population':
        return sorted.sort((a, b) => {
          const aPopulation = a.population ?? -1;
          const bPopulation = b.population ?? -1;
          if (aPopulation !== bPopulation) return bPopulation - aPopulation;
          return this.titleKey(a).localeCompare(this.titleKey(b));
        });
      case 'density':
        return sorted.sort((a, b) => {
          const aDensity = this.populationDensityForWiki(a) ?? -1;
          const bDensity = this.populationDensityForWiki(b) ?? -1;
          if (aDensity !== bDensity) return bDensity - aDensity;
          return this.titleKey(a).localeCompare(this.titleKey(b));
        });
      case 'region':
        return sorted.sort((a, b) => {
          const aRegion = this.globalRegionForWiki(a);
          const bRegion = this.globalRegionForWiki(b);
          const aIndex = GLOBAL_REGION_ORDER.indexOf(aRegion);
          const bIndex = GLOBAL_REGION_ORDER.indexOf(bRegion);
          if (aIndex !== bIndex) return aIndex - bIndex;
          if (aRegion !== bRegion) return aRegion.localeCompare(bRegion);
          return this.titleKey(a).localeCompare(this.titleKey(b));
        });
      case 'time':
        return sorted.sort((a, b) => {
          const aMinutes = this.localMinutesForWiki(a);
          const bMinutes = this.localMinutesForWiki(b);
          if (aMinutes !== null && bMinutes !== null && aMinutes !== bMinutes) {
            return aMinutes - bMinutes;
          }
          if (aMinutes !== null && bMinutes === null) return -1;
          if (aMinutes === null && bMinutes !== null) return 1;
          return this.titleKey(a).localeCompare(this.titleKey(b));
        });
      case 'temp':
        return sorted.sort((a, b) => {
          const aTemp = this.temperatureForWiki(a)?.fahrenheit ?? null;
          const bTemp = this.temperatureForWiki(b)?.fahrenheit ?? null;
          if (aTemp !== null && bTemp !== null && aTemp !== bTemp) {
            return bTemp - aTemp;
          }
          if (aTemp !== null && bTemp === null) return -1;
          if (aTemp === null && bTemp !== null) return 1;
          return this.titleKey(a).localeCompare(this.titleKey(b));
        });
      case 'featured':
      default:
        return this.activeCategory() === UNIVERSITIES_CATEGORY
          ? sorted.sort((a, b) => (a.cohortRank ?? Number.MAX_SAFE_INTEGER) - (b.cohortRank ?? Number.MAX_SAFE_INTEGER))
          : sorted;
    }
  }

  private titleKey(wiki: PublicWikiCatalogItem): string {
    return this.normalizeVisibleWikiTitle(wiki.title).replace(/^living\s*wiki:\s*/i, '').trim().toLowerCase();
  }

  private cityNameKey(wiki: PublicWikiCatalogItem): string {
    return this.normalizeVisibleWikiTitle(wiki.title)
      .replace(/^living\s*wiki:\s*/i, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .toLowerCase();
  }

  private normalizeVisibleWikiTitle(title: string): string {
    return title.replace(/^my\s+living\s*wiki:/i, 'LivingWiki:').trim();
  }

  private directorySuggestionScore(wiki: PublicWikiCatalogItem, rawQuery: string): number {
    const query = this.normalizeSearchValue(rawQuery);
    if (!query) return Number.MAX_SAFE_INTEGER;
    const name = this.normalizeSearchValue(this.cityDisplayName(wiki));
    const subtitle = this.normalizeSearchValue(wiki.subtitle);
    const location = this.normalizeSearchValue(this.isFrontPage
      ? [wiki.countryLabel, wiki.universityCity, wiki.universityState, wiki.globalRegion].filter(Boolean).join(' ')
      : this.directorySuggestionMeta(wiki));
    const acronym = name.split(' ').filter((word) => !['of', 'the', 'and', 'at'].includes(word)).map((word) => word[0]).join('');

    if (name === query || acronym === query) return 0;
    if (name.startsWith(query)) return 10;
    if (name.split(' ').some((word) => word.startsWith(query))) return 20;
    if (acronym.startsWith(query)) return 25;
    if (name.includes(query)) return 30;
    if (subtitle.startsWith(query)) return 35;
    if (location.startsWith(query)) return 40;
    if (location.includes(query)) return 50;
    return Number.MAX_SAFE_INTEGER;
  }

  private normalizeSearchValue(value: string | null | undefined): string {
    return (value ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .toLowerCase();
  }

  private homePreferencesStorageKey(): string {
    return `${HOME_PREFERENCES_STORAGE_PREFIX}:${this.authService.uid() || 'guest'}`;
  }

  private loadHomePreferences(): void {
    const profile = this.authService.profile();
    let local: { citySlug?: string | null; universitySlug?: string | null } = {};
    if (this.isBrowser) {
      try {
        local = JSON.parse(window.localStorage.getItem(this.homePreferencesStorageKey()) ?? '{}') as typeof local;
      } catch {
        local = {};
      }
    }

    this.mobileSelectedCitySlug.set(profile?.preferredCitySlug ?? local.citySlug ?? 'philly');
    this.mobileSelectedUniversitySlug.set(profile?.preferredUniversitySlug ?? local.universitySlug ?? null);
  }

  private validateHomePreferences(): void {
    const citySlug = this.mobileSelectedCitySlug();
    if (citySlug && !this.liveWikis().some((wiki) => this.categoryForWiki(wiki) === CITIES_CATEGORY && wiki.slug === citySlug)) {
      const philadelphia = this.liveWikis().find((wiki) =>
        this.categoryForWiki(wiki) === CITIES_CATEGORY
        && (wiki.slug === 'philly' || this.cityNameKey(wiki) === 'philadelphia'),
      );
      this.mobileSelectedCitySlug.set(philadelphia?.slug ?? null);
    }
    const universitySlug = this.mobileSelectedUniversitySlug();
    if (universitySlug && !this.liveWikis().some((wiki) => this.categoryForWiki(wiki) === UNIVERSITIES_CATEGORY && wiki.slug === universitySlug)) {
      this.mobileSelectedUniversitySlug.set(null);
    }
    this.saveHomePreferencesLocally();
  }

  private saveHomePreferencesLocally(): void {
    if (!this.isBrowser) return;
    window.localStorage.setItem(this.homePreferencesStorageKey(), JSON.stringify({
      citySlug: this.mobileSelectedCitySlug(),
      universitySlug: this.mobileSelectedUniversitySlug(),
    }));
  }

  async retryHomePreferenceSave(): Promise<void> {
    if (this.pendingHomePreferences) await this.persistHomePreferences(this.pendingHomePreferences);
  }

  private async saveHomePreferencesToProfile(cityChanged = false): Promise<void> {
    if (!this.isBrowser || !this.authService.uid()) return;
    await this.persistHomePreferences({
      preferredCitySlug: cityChanged ? this.mobileSelectedCitySlug() : (this.pendingHomePreferences ? this.pendingHomePreferences.preferredCitySlug : this.authService.profile()?.preferredCitySlug ?? null),
      preferredUniversitySlug: this.mobileSelectedUniversitySlug(),
    });
  }

  private async persistHomePreferences(preferences: { preferredCitySlug: string | null; preferredUniversitySlug: string | null }): Promise<void> {
    const uid = this.authService.uid();
    this.pendingHomePreferences = preferences;
    this.isSavingHomePreference.set(true);
    this.homePreferenceError.set(null);
    const save = this.homePreferenceSaveQueue.then(async () => {
      if (this.authService.uid() !== uid) return;
      try {
        await this.authService.updateHomePreferences(preferences);
        if (this.pendingHomePreferences === preferences) {
          this.pendingHomePreferences = null;
          this.homePreferenceError.set(null);
        }
      } catch {
        this.homePreferenceError.set($localize`Your home preference could not be saved. Weekly emails still follow your last saved city.`);
      }
    });
    this.homePreferenceSaveQueue = save;
    await save;
    if (this.homePreferenceSaveQueue === save) this.isSavingHomePreference.set(false);
  }

  globalRegionForWiki(wiki: PublicWikiCatalogItem): string {
    const explicit = wiki.globalRegion?.trim();
    if (explicit) {
      return explicit;
    }

    const country = wiki.countryLabel?.trim();
    const match = COUNTRY_REGION_HINTS.find((hint) => country && hint.countries.includes(country));
    return match?.region ?? 'Other';
  }

  private localMinutesForWiki(wiki: PublicWikiCatalogItem): number | null {
    const timezone = wiki.timezone?.trim();
    if (!timezone) {
      return null;
    }

    try {
      const parts = this.localTimePartsFormatter(timezone).formatToParts(new Date());
      const hour = Number(parts.find((part) => part.type === 'hour')?.value);
      const minute = Number(parts.find((part) => part.type === 'minute')?.value);
      if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
        return null;
      }
      return (hour % 24) * 60 + minute;
    } catch {
      return null;
    }
  }

  private localTimeFormatter(timezone: string): Intl.DateTimeFormat {
    const cached = this.localTimeFormatterCache.get(timezone);
    if (cached) {
      return cached;
    }

    const formatter = new Intl.DateTimeFormat(this.localeId, {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
    });
    this.localTimeFormatterCache.set(timezone, formatter);
    return formatter;
  }

  private localTimePartsFormatter(timezone: string): Intl.DateTimeFormat {
    const cached = this.localTimePartsFormatterCache.get(timezone);
    if (cached) {
      return cached;
    }

    const formatter = new Intl.DateTimeFormat(this.localeId, {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    this.localTimePartsFormatterCache.set(timezone, formatter);
    return formatter;
  }

  private localTimeHeroFormatter(timezone: string): Intl.DateTimeFormat {
    const cached = this.localTimeHeroFormatterCache.get(timezone);
    if (cached) {
      return cached;
    }

    const formatter = new Intl.DateTimeFormat(this.localeId, {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    this.localTimeHeroFormatterCache.set(timezone, formatter);
    return formatter;
  }

  private timezoneFormatter(timezone: string): Intl.DateTimeFormat {
    const cached = this.timezoneFormatterCache.get(timezone);
    if (cached) {
      return cached;
    }

    const formatter = new Intl.DateTimeFormat(this.localeId, {
      timeZone: timezone,
      timeZoneName: 'short',
    });
    this.timezoneFormatterCache.set(timezone, formatter);
    return formatter;
  }

  private async ensureTemperatures(): Promise<void> {
    if (this.isLoadingTemperatures()) {
      return;
    }

    const existing = this.cityTemperatures();
    const candidates = this.liveWikis().filter((wiki) => this.categoryForWiki(wiki) === CITIES_CATEGORY && !existing[this.wikiKey(wiki)]);
    if (candidates.length === 0) {
      return;
    }

    this.isLoadingTemperatures.set(true);
    this.temperatureError.set(null);

    let failedBatches = 0;
    try {
      for (let index = 0; index < candidates.length; index += TEMPERATURE_BATCH_SIZE) {
        const batch = candidates.slice(index, index + TEMPERATURE_BATCH_SIZE);
        try {
          const readings = await this.fetchTemperatureBatch(batch);
          this.cityTemperatures.update((current) => ({ ...current, ...readings }));
        } catch {
          failedBatches += 1;
        }
      }
    } finally {
      if (failedBatches > 0) {
        this.temperatureError.set(`${failedBatches} temperature batch${failedBatches === 1 ? '' : $localize`es`} failed.`);
      }
      this.isLoadingTemperatures.set(false);
    }
  }

  private async fetchTemperatureBatch(wikis: PublicWikiCatalogItem[]): Promise<Record<string, CityTemperatureReading>> {
    const locatedWikis = (
      await Promise.all(
        wikis.map(async (wiki) => ({
          wiki,
          coordinates: await this.ensureTemperatureCoordinates(wiki),
        })),
      )
    ).filter((item): item is { wiki: PublicWikiCatalogItem; coordinates: CityTemperatureCoordinates } => item.coordinates !== null);

    if (locatedWikis.length === 0) {
      return {};
    }

    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', locatedWikis.map((item) => String(item.coordinates.latitude)).join(','));
    url.searchParams.set('longitude', locatedWikis.map((item) => String(item.coordinates.longitude)).join(','));
    url.searchParams.set('current', 'temperature_2m');
    url.searchParams.set('temperature_unit', 'fahrenheit');
    url.searchParams.set('timezone', 'auto');

    const response = await fetch(url.toString());
    if (!response.ok) {
      throw Error();
    }

    const payload = (await response.json()) as OpenMeteoLocationResponse | OpenMeteoLocationResponse[];
    const locations = Array.isArray(payload) ? payload : [payload];
    const fetchedAt = new Date().toISOString();
    const readings: Record<string, CityTemperatureReading> = {};

    locations.forEach((location, index) => {
      const wiki = locatedWikis[index]?.wiki;
      const temperature = location.current?.temperature_2m;
      if (!wiki || typeof temperature !== 'number' || !Number.isFinite(temperature)) {
        return;
      }

      readings[this.wikiKey(wiki)] = {
        fahrenheit: temperature,
        fetchedAt,
      };
    });

    return readings;
  }

  private temperatureForWiki(wiki: PublicWikiCatalogItem): CityTemperatureReading | null {
    return this.cityTemperatures()[this.wikiKey(wiki)] ?? null;
  }

  private async ensureTemperatureCoordinates(wiki: PublicWikiCatalogItem): Promise<CityTemperatureCoordinates | null> {
    const existing = this.coordinatePair(wiki);
    if (existing) {
      return existing;
    }

    const key = this.wikiKey(wiki);
    const pending = this.pendingTemperatureCoordinateLookups.get(key);
    if (pending) {
      return pending;
    }

    const lookup = this.fetchTemperatureCoordinates(wiki).finally(() => {
      this.pendingTemperatureCoordinateLookups.delete(key);
    });
    this.pendingTemperatureCoordinateLookups.set(key, lookup);
    return lookup;
  }

  private async fetchTemperatureCoordinates(wiki: PublicWikiCatalogItem): Promise<CityTemperatureCoordinates | null> {
    const query = this.temperatureGeocodeQuery(wiki);
    if (!query) {
      return null;
    }

    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', query);
    url.searchParams.set('count', '10');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');

    const response = await fetch(url.toString());
    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as OpenMeteoGeocodingResponse;
    const results = payload.results ?? [];
    const result = this.bestTemperatureGeocodingResult(wiki, results);
    const latitude = result?.latitude;
    const longitude = result?.longitude;
    const coordinates = this.asCoordinatePair(latitude, longitude);
    if (!coordinates) {
      return null;
    }

    this.cityTemperatureCoordinates.update((current) => ({
      ...current,
      [this.wikiKey(wiki)]: coordinates,
    }));
    return coordinates;
  }

  private bestTemperatureGeocodingResult(
    wiki: PublicWikiCatalogItem,
    results: OpenMeteoGeocodingResult[],
  ): OpenMeteoGeocodingResult | null {
    if (results.length === 0) {
      return null;
    }

    const country = wiki.countryLabel?.trim().toLowerCase();
    const title = this.cityNameKey(wiki);
    return (
      results.find((result) => country && result.country?.trim().toLowerCase() === country) ??
      results.find((result) => result.name?.trim().toLowerCase() === title) ??
      results[0] ??
      null
    );
  }

  private temperatureGeocodeQuery(wiki: PublicWikiCatalogItem): string {
    const key = this.cityNameKey(wiki);
    const aliases: Record<string, string> = {
      philly: 'Philadelphia',
      'birmingham uk': 'Birmingham',
      'hong kong': 'Hong Kong',
      'ho chi minh city': 'Ho Chi Minh City',
      'new york city': 'New York',
      'san francisco': 'San Francisco',
      'abu dhabi': 'Abu Dhabi',
      'buenos aires': 'Buenos Aires',
      'dar es salaam': 'Dar es Salaam',
      'kuala lumpur': 'Kuala Lumpur',
      'kuwait city': 'Kuwait City',
      'las vegas': 'Las Vegas',
      'los angeles': 'Los Angeles',
      'mexico city': 'Mexico City',
    };
    return aliases[key] ?? this.cityDisplayName(wiki);
  }

  private temperatureTone(wiki: PublicWikiCatalogItem): (typeof TEMPERATURE_TONES)[number] | typeof TEMPERATURE_NEUTRAL_TONE {
    const fahrenheit = this.temperatureForWiki(wiki)?.fahrenheit ?? null;
    if (fahrenheit === null) {
      return TEMPERATURE_NEUTRAL_TONE;
    }

    return TEMPERATURE_TONES.find((tone) => fahrenheit >= tone.min) ?? TEMPERATURE_NEUTRAL_TONE;
  }

  private populationDensityForWiki(wiki: PublicWikiCatalogItem): number | null {
    if (
      typeof wiki.populationDensityPerKm2 === 'number' &&
      Number.isFinite(wiki.populationDensityPerKm2) &&
      wiki.populationDensityPerKm2 > 0
    ) {
      return Math.round(wiki.populationDensityPerKm2);
    }
    if (
      typeof wiki.areaKm2 === 'number' &&
      Number.isFinite(wiki.areaKm2) &&
      wiki.areaKm2 > 0 &&
      typeof wiki.population === 'number' &&
      Number.isFinite(wiki.population) &&
      wiki.population > 0
    ) {
      return Math.round(wiki.population / wiki.areaKm2);
    }
    const density = CITY_DENSITY_PER_KM2_BY_KEY[this.cityNameKey(wiki)];
    return typeof density === 'number' && Number.isFinite(density) && density > 0 ? density : null;
  }

  private densityTone(wiki: PublicWikiCatalogItem): (typeof DENSITY_TONES)[number] | typeof DENSITY_NEUTRAL_TONE {
    const density = this.populationDensityForWiki(wiki);
    if (density === null) {
      return DENSITY_NEUTRAL_TONE;
    }

    return DENSITY_TONES.find((tone) => density >= tone.min) ?? DENSITY_NEUTRAL_TONE;
  }

  private timeTone(wiki: PublicWikiCatalogItem): (typeof TIME_TONES)[number] | typeof TIME_NEUTRAL_TONE {
    const minutes = this.localMinutesForWiki(wiki);
    if (minutes === null) {
      return TIME_NEUTRAL_TONE;
    }

    const hour = Math.floor(minutes / 60);
    return TIME_TONES.find((tone) => hour >= tone.start && hour < tone.end) ?? TIME_NEUTRAL_TONE;
  }

  private coordinatePair(wiki: PublicWikiCatalogItem): { latitude: number; longitude: number } | null {
    const stored = this.asCoordinatePair(wiki.latitude, wiki.longitude);
    if (stored) return stored;

    return this.cityTemperatureCoordinates()[this.wikiKey(wiki)] ?? null;
  }

  private asCoordinatePair(latitude: unknown, longitude: unknown): CityTemperatureCoordinates | null {
    if (
      typeof latitude === 'number' &&
      typeof longitude === 'number' &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180
    ) {
      return { latitude, longitude };
    }

    return null;
  }

  private cityTemperatureTotalCount(): number {
    return this.liveWikis().filter((wiki) => this.categoryForWiki(wiki) === CITIES_CATEGORY).length;
  }

  private wikiKey(wiki: PublicWikiCatalogItem): string {
    return wiki.slug?.trim().toLowerCase() || this.titleKey(wiki);
  }

  private formatCompactNumber(value: number): string {
    return new Intl.NumberFormat(this.localeId, {
      notation: Math.abs(value) >= 10_000 ? 'compact' : 'standard',
      maximumFractionDigits: Math.abs(value) >= 10_000 ? 1 : 0,
    }).format(value);
  }

  private shortTimezone(timezone: string): string {
    const parts = timezone.split('/');
    const label = parts.length > 0 ? parts[parts.length - 1] : timezone;
    return label.replaceAll('_', ' ');
  }
}
