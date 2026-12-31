import type { LanguageCode, NavTab } from '../types';

export interface AutomationFeatureItem {
  id: string;
  problemBn: string;
  problemEn: string;
  solutionBn: string;
  solutionEn: string;
  tab: NavTab;
}

export const AIPRAKTOR_FEATURES: AutomationFeatureItem[] = [
  {
    id: 'auto_reply',
    problemBn: 'রাতে কাস্টমারের মেসেজ আসে',
    problemEn: 'Customers message late at night',
    solutionBn: '২৪/৭ AI Auto Reply',
    solutionEn: '24/7 AI Auto Reply',
    tab: 'inbox',
  },
  {
    id: 'kb',
    problemBn: 'বারবার একই প্রশ্নের উত্তর দিতে হয়',
    problemEn: 'Repetitive customer questions',
    solutionBn: 'AI Knowledge Base',
    solutionEn: 'AI Knowledge Base',
    tab: 'kb',
  },
  {
    id: 'image_rec',
    problemBn: 'কাস্টমার ছবি পাঠিয়ে দাম জানতে চায়',
    problemEn: 'Customers send photos asking price',
    solutionBn: 'AI Image Recognition',
    solutionEn: 'AI Image Recognition',
    tab: 'inbox',
  },
  {
    id: 'voice_rec',
    problemBn: 'কাস্টমার ভয়েস মেসেজ পাঠায়',
    problemEn: 'Customers send voice notes',
    solutionBn: 'AI Voice Recognition',
    solutionEn: 'AI Voice Recognition',
    tab: 'inbox',
  },
  {
    id: 'order_collect',
    problemBn: 'অর্ডার নিতে অনেক সময় লাগে',
    problemEn: 'Manual order collection is slow',
    solutionBn: 'Automatic Order Collection',
    solutionEn: 'Automatic Order Collection',
    tab: 'orders',
  },
  {
    id: 'followup',
    problemBn: 'কাস্টমার দাম জেনে চলে যায়',
    problemEn: 'Leads leave after asking price',
    solutionBn: 'Automatic Follow-up',
    solutionEn: 'Automatic Follow-up',
    tab: 'followups',
  },
  {
    id: 'inventory',
    problemBn: 'স্টকের ভুল তথ্য দেওয়া হয়',
    problemEn: 'Incorrect stock info is shared',
    solutionBn: 'Real-time Inventory Check',
    solutionEn: 'Real-time Inventory Check',
    tab: 'inventory',
  },
  {
    id: 'courier',
    problemBn: 'কুরিয়ার বুকিং করতে সময় লাগে',
    problemEn: 'Courier booking takes too long',
    solutionBn: 'Courier API Integration',
    solutionEn: 'Courier API Integration',
    tab: 'orders',
  },
  {
    id: 'sales_agent',
    problemBn: 'অনেক মডারেটর রাখতে হয়',
    problemEn: 'High moderator staffing costs',
    solutionBn: 'AI Sales Agent',
    solutionEn: 'AI Sales Agent',
    tab: 'agent',
  },
  {
    id: 'crm',
    problemBn: 'কাস্টমারের পুরোনো তথ্য খুঁজে পাওয়া যায় না',
    problemEn: 'Lost customer order history',
    solutionBn: 'Customer CRM',
    solutionEn: 'Customer CRM',
    tab: 'crm',
  },
  {
    id: 'handoff',
    problemBn: 'অভিযোগ সামলাতে সমস্যা হয়',
    problemEn: 'Hard to handle complaints',
    solutionBn: 'Human Agent Transfer',
    solutionEn: 'Human Agent Transfer',
    tab: 'inbox',
  },
  {
    id: 'appointments',
    problemBn: 'সার্ভিস বুকিং ম্যানেজ করা কঠিন',
    problemEn: 'Hard to manage service bookings',
    solutionBn: 'AI Appointment Booking',
    solutionEn: 'AI Appointment Booking',
    tab: 'appointments',
  },
];

export const NAV_LABELS: Record<NavTab, { bn: string; en: string }> = {
  super_admin: { bn: 'সুপার অ্যাডমিন প্যানেল', en: 'Super Admin' },
  overview: { bn: 'ড্যাশবোর্ড', en: 'Overview' },
  inbox: { bn: 'ইনবক্স', en: 'AI Inbox' },
  orders: { bn: 'অর্ডার ও কুরিয়ার', en: 'Orders & Courier' },
  inventory: { bn: 'ইনভেন্টরি', en: 'Inventory' },
  kb: { bn: 'নলেজ বেস', en: 'Knowledge Base' },
  crm: { bn: 'কাস্টমার CRM', en: 'Customer CRM' },
  followups: { bn: 'ফলো-আপ', en: 'Follow-ups' },
  appointments: { bn: 'অ্যাপয়েন্টমেন্ট', en: 'Appointments' },
  integrations: { bn: 'ইন্টিগ্রেশন ও উইজেট', en: 'Integrations & Embed' },
  campaigns: { bn: 'ব্রডকাস্ট ও কার্ট রিকভারি', en: 'Campaigns & Cart Recovery' },
  call_logs: { bn: 'ভয়েস কল ও SMS রিপোর্ট', en: 'Call & SMS Logs' },
  script_templates: { bn: 'স্ক্রিপ্ট ও SMS টেমপ্লেট', en: 'Script & Templates' },
  notifications: { bn: 'নোটিফিকেশন', en: 'Notifications' },
  accounting: { bn: 'একাউন্টিং ও লাভ', en: 'Accounting & Profit' },
  comment_triggers: { bn: 'কমেন্ট-টু-DM', en: 'Comment Triggers' },
  google_insights: { bn: 'Google ও SEO ইনসাইট', en: 'Google & SEO Insights' },
  custom_model: { bn: 'কাস্টম AI মডেল ও কি', en: 'Custom AI Model Key' },
  support_audit: { bn: 'সাপোর্ট ও অডিট', en: 'Support & Audit' },
  agent: { bn: 'AI সেলস এজেন্ট', en: 'AI Sales Agent' },
};

export function t(lang: LanguageCode, bn: string, en: string): string {
  return lang === 'bn' ? bn : en;
}
