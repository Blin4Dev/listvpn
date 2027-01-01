import React from 'react';
import {
  DollarSign, Zap, Send, Cloud, FileText, Shield, ShieldAlert, Database, Mail, Fingerprint, Bot, Smartphone, Download,
} from 'lucide-react';
import type { ToastType } from '../../lib/types';
import { AntiAbuseSettingsTab } from './AntiAbuseTab';
import { AppApiSettingsTab } from './AppApiTab';
import { AppLinksSettingsTab } from './AppLinksTab';
import { BackupSettingsTab } from './BackupsTab';
import { CaptchaSettingsTab } from './CaptchaTab';
import { ForumSettingsTab } from './ForumTab';
import { LegalSettingsTab } from './LegalTab';
import { MailSettingsTab } from './MailTab';
import { PricesSettingsTab } from './PricesTab';
import { ProjectSettingsTab } from './ProjectTab';
import { SquadsPage } from './SquadsTab';
import { StorageSettingsTab } from './StorageTab';

export type Tab = 'project' | 'app' | 'applinks' | 'price' | 'antiabuse' | 'offer' | 'privacy' | 'squads' | 'mail' | 'captcha' | 'backups' | 'forum' | 'storage';

// разделы настроек (подменю в сайдбаре)
export const SETTINGS_SECTIONS: { id: Tab; icon: React.ElementType; label: string }[] = [
  { id: 'project', icon: Bot, label: 'Проект: бот и оплата' },
  { id: 'app', icon: Smartphone, label: 'Приложение (API)' },
  { id: 'applinks', icon: Download, label: 'Ссылки на приложения' },
  { id: 'price', icon: DollarSign, label: 'Цены' },
  { id: 'antiabuse', icon: ShieldAlert, label: 'Анти-абуз' },
  { id: 'offer', icon: FileText, label: 'Оферта' },
  { id: 'privacy', icon: Shield, label: 'Конфиденциальность' },
  { id: 'squads', icon: Zap, label: 'Сквады' },
  { id: 'mail', icon: Mail, label: 'Почта' },
  { id: 'captcha', icon: Fingerprint, label: 'Капча' },
  { id: 'forum', icon: Send, label: 'Уведомления' },
  { id: 'backups', icon: Cloud, label: 'Резервные копии' },
  { id: 'storage', icon: Database, label: 'Хранилище S3' },
];

export const SettingsPage: React.FC<{ onToast: (t: string, m: string, ty: ToastType) => void; tab: Tab; onTab?: (t: Tab) => void }> = ({ onToast, tab }) => (
  <div style={{ maxWidth: 980 }}>
    {tab === 'project' && <ProjectSettingsTab onToast={onToast} />}
    {tab === 'app' && <AppApiSettingsTab onToast={onToast} />}
    {tab === 'applinks' && <AppLinksSettingsTab onToast={onToast} />}
    {tab === 'price' && <PricesSettingsTab onToast={onToast} />}
    {tab === 'antiabuse' && <AntiAbuseSettingsTab onToast={onToast} />}
    {tab === 'offer' && <LegalSettingsTab kind="offer" title="Договор оферты" onToast={onToast} />}
    {tab === 'privacy' && <LegalSettingsTab kind="privacy" title="Политика конфиденциальности" onToast={onToast} />}
    {tab === 'squads' && <SquadsPage onToast={onToast} />}
    {tab === 'mail' && <MailSettingsTab onToast={onToast} />}
    {tab === 'captcha' && <CaptchaSettingsTab onToast={onToast} />}
    {tab === 'forum' && <ForumSettingsTab onToast={onToast} />}
    {tab === 'backups' && <BackupSettingsTab onToast={onToast} />}
    {tab === 'storage' && <StorageSettingsTab onToast={onToast} />}
  </div>
);
