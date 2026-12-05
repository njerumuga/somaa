import { z } from 'zod';

export const galleryCategories = [
  'Campus',
  'Academics',
  'Sports & Clubs',
  'Events',
] as const;

export type GalleryCategory = (typeof galleryCategories)[number];

export interface WebsiteProgram {
  title: string;
  grades: string;
  description: string;
}

export interface WebsiteGalleryItem {
  id: string;
  url: string;
  caption: string;
  category: GalleryCategory;
}

export interface WebsiteStats {
  students?: number;
  teachers?: number;
  kcpe_mean?: string;
  years_of_excellence?: number;
}

export interface WebsiteConfig {
  logo_url: string;
  hero_image_url: string;
  motto: string;
  tagline: string;
  about_summary: string;
  vision: string;
  mission: string;
  principal_name: string;
  principal_title: string;
  principal_photo_url: string;
  principal_welcome: string;
  students: number;
  teachers: number;
  kcpe_mean: string;
  years_of_excellence: number;
  stats?: WebsiteStats;
  programs: WebsiteProgram[];
  clubs: string[];
  term_dates: string;
  admissions_open: boolean;
  admissions_note: string;
  gallery: WebsiteGalleryItem[];
  phone: string;
  whatsapp: string;
  email: string;
  physical_address: string;
  po_box: string;
  google_maps_embed_url: string;
  facebook_url: string;
  instagram_url: string;
  youtube_url: string;
}

const websiteProgramSchema = z.object({
  title: z.string().trim().min(1).max(100),
  grades: z.string().trim().max(120),
  description: z.string().trim().max(1000),
});

const websiteGalleryItemSchema = z.object({
  id: z.string().min(1).max(100),
  url: z.union([z.string().url().max(2048), z.literal(''), z.null()]).transform((value) => value ?? ''),
  caption: z.string().max(240),
  category: z.enum(galleryCategories),
});

const optionalUrlSchema = z
  .union([z.string().url().max(2048), z.literal(''), z.null()])
  .optional()
  .transform((value) => value ?? '');
const optionalEmailSchema = z
  .union([z.string().email().max(254), z.literal(''), z.null()])
  .optional()
  .transform((value) => value ?? '');

export const websiteConfigSchema = z.object({
  logo_url: optionalUrlSchema,
  hero_image_url: optionalUrlSchema,
  motto: z.string().max(300),
  tagline: z.string().max(300),
  about_summary: z.string().max(3000),
  vision: z.string().max(1500),
  mission: z.string().max(1500),
  principal_name: z.string().max(120),
  principal_title: z.string().max(120),
  principal_photo_url: optionalUrlSchema,
  principal_welcome: z.string().max(5000),
  students: z.number().int().min(0).max(100000),
  teachers: z.number().int().min(0).max(10000),
  kcpe_mean: z.string().max(40),
  years_of_excellence: z.number().int().min(0).max(300),
  stats: z.object({
    students: z.number().int().min(0).max(100000).optional(),
    teachers: z.number().int().min(0).max(10000).optional(),
    kcpe_mean: z.string().max(40).optional(),
    years_of_excellence: z.number().int().min(0).max(300).optional(),
  }).passthrough().optional(),
  programs: z.array(websiteProgramSchema).max(20),
  clubs: z.array(z.string().trim().min(1).max(100)).max(50),
  term_dates: z.string().max(3000),
  admissions_open: z.boolean(),
  admissions_note: z.string().max(1000),
  gallery: z.array(websiteGalleryItemSchema).max(100),
  phone: z.string().max(40),
  whatsapp: z.string().max(40),
  email: optionalEmailSchema,
  physical_address: z.string().max(300),
  po_box: z.string().max(120),
  google_maps_embed_url: optionalUrlSchema,
  facebook_url: optionalUrlSchema,
  instagram_url: optionalUrlSchema,
  youtube_url: optionalUrlSchema,
});

export const defaultWebsiteConfig: WebsiteConfig = {
  logo_url: '',
  hero_image_url: '',
  motto: 'Knowledge, character and service',
  tagline: 'Growing learners into confident, compassionate leaders.',
  about_summary:
    'We are a Kenyan learning community committed to nurturing every learner through quality teaching, strong values and a safe, supportive environment.',
  vision: 'To be a centre of excellence that inspires lifelong learning and service.',
  mission:
    'To provide inclusive, values-based education that equips every learner with the knowledge, skills and confidence to thrive.',
  principal_name: '',
  principal_title: 'Principal',
  principal_photo_url: '',
  principal_welcome:
    'Welcome to our school. We partner with families to help every learner discover their strengths, grow in character and achieve their potential.',
  students: 0,
  teachers: 0,
  kcpe_mean: '',
  years_of_excellence: 0,
  programs: [
    {
      title: 'ECDE / Early Years',
      grades: 'PP1 – PP2',
      description:
        'A caring, play-based foundation for communication, creativity and early numeracy.',
    },
    {
      title: 'Primary School',
      grades: 'Grades 1 – 6',
      description:
        'Competency-Based Curriculum learning that builds strong foundations and practical skills.',
    },
    {
      title: 'Junior School',
      grades: 'Grades 7 – 9',
      description:
        'Learner-centred CBC pathways that develop critical thinking, responsibility and talent.',
    },
  ],
  clubs: ['Music', 'Football', 'Athletics', 'Scouts', 'Environmental Club'],
  term_dates:
    'Term 1: January – April\nTerm 2: May – August\nTerm 3: September – December\nPlease contact the school to confirm the current academic calendar.',
  admissions_open: true,
  admissions_note: 'Contact our admissions team to arrange a visit or learn about placement.',
  gallery: [],
  phone: '',
  whatsapp: '',
  email: '',
  physical_address: '',
  po_box: '',
  google_maps_embed_url: '',
  facebook_url: '',
  instagram_url: '',
  youtube_url: '',
};

export function normalizeWebsiteConfig(
  value: unknown,
  legacy: Partial<Pick<
    WebsiteConfig,
    'logo_url' | 'motto' | 'principal_welcome' | 'term_dates' | 'phone' | 'email'
  >> = {},
): WebsiteConfig {
  const raw = typeof value === 'object' && value !== null
    ? value as Record<string, unknown>
    : {};
  const parsed = websiteConfigSchema.safeParse({
    ...defaultWebsiteConfig,
    ...raw,
  });
  if (!parsed.success) return { ...defaultWebsiteConfig };
  const config = parsed.data as WebsiteConfig;
  const useLegacyValue = (
    key: keyof typeof legacy,
  ) => Object.hasOwn(raw, key) ? config[key] : legacy[key] || config[key];
  return {
    ...config,
    logo_url: useLegacyValue('logo_url'),
    motto: useLegacyValue('motto'),
    principal_welcome: useLegacyValue('principal_welcome'),
    term_dates: useLegacyValue('term_dates'),
    phone: useLegacyValue('phone'),
    email: useLegacyValue('email'),
  };
}
