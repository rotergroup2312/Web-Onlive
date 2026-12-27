import type { BlockDefinition, PageBlock } from '../types';

export const BLOCK_CATALOG: BlockDefinition[] = [
  {
    type: 'hero',
    label: 'Hero Bölməsi',
    description: 'Əsas başlıq, alt mətn və CTA düyməsi',
    defaultProps: {
      heading: 'Bakıda Müasir Texnologiya və Rəqəmsal Həllər',
      subheading:
        'Biznesiniz üçün etibarlı avadanlıqlar, zəmanətli servis və eyni gün çatdırılma xidməti.',
      ctaLabel: 'Kataloqa bax',
      accentColor: '#FF4E00',
    },
  },
  {
    type: 'about',
    label: 'Haqqımızda',
    description: 'Brend hekayəsi və üstünlüklər',
    defaultProps: {
      heading: '12 illik təcrübə və 14,000+ məmnun müştəri',
      subheading:
        'Bakı Elektronika olaraq rəsmi tərəfdaşlıq, şəffaf qiymət siyasəti və peşəkar korporativ xidmət təqdim edirik.',
    },
  },
  {
    type: 'services',
    label: 'Xidmətlər',
    description: '3 sütunlu əsas xidmət kartları',
    defaultProps: {
      heading: 'Əsas xidmətlərimiz',
      subheading: 'Fərdi və korporativ müştərilər üçün tam dəstək paketi',
      items: [
        { title: 'Rəsmi Zəmanət', detail: 'Bütün məhsullara 24 ay rəsmi servis zəmanəti' },
        { title: 'Sürətli Çatdırılma', detail: 'Bakı daxilində 3 saat ərzində kuryer çatdırılması' },
        { title: 'Korporativ Təchizat', detail: 'Müəssisələr üçün xüsusi B2B qiymətləndirmə' },
      ],
    },
  },
  {
    type: 'menu',
    label: 'Menyu / Qiymət Cədvəli',
    description: 'Qiymətli məhsul və ya menyu siyahısı',
    defaultProps: {
      heading: 'Populyar seçimlər',
      subheading: 'Ən çox sifariş olunan mövqelər',
      items: [
        { title: 'Smart POS Terminal Pro', detail: 'Sensor ekran + çek printer', meta: '890 ₼' },
        { title: 'Bulud ERP İllik Lisenziya', detail: 'Limitsiz filial və istifadəçi', meta: '1,450 ₼' },
        { title: 'QR Menyu İnteqrasiyası', detail: 'Çoxdilli menyu və WhatsApp sifariş', meta: '420 ₼' },
      ],
    },
  },
  {
    type: 'stats',
    label: 'Statistika',
    description: 'Rəqəmlərlə əsas göstəricilər',
    defaultProps: {
      heading: 'Rəqəmlərlə güvən',
      subheading: 'Ölçülə bilən keyfiyyət göstəricilərimiz',
      items: [
        { title: '14,500+', detail: 'Aktiv müştəri' },
        { title: '99.4%', detail: 'Məmnuniyyət dərəcəsi' },
        { title: '24/7', detail: 'Texniki dəstək' },
      ],
    },
  },
  {
    type: 'gallery',
    label: 'Qalereya',
    description: 'Vizual layihə və məhsul vitrini',
    defaultProps: {
      heading: 'Layihə vitrini',
      subheading: 'Təhvil verilmiş seçilmiş işlərimiz',
      items: [
        { title: 'Nizami Filialı', detail: 'Müasir satış salonu' },
        { title: 'Korporativ Ofis', detail: 'Tam İT infrastrukturu' },
        { title: 'Servis Mərkəzi', detail: 'Sertifikatlı laboratoriya' },
      ],
    },
  },
  {
    type: 'testimonials',
    label: 'Müştəri Rəyləri',
    description: 'Təsdiqlənmiş müştəri rəyləri',
    defaultProps: {
      heading: 'Müştərilərimiz nə deyir?',
      subheading: 'Tərəfdaş şirkətlərin real rəyləri',
      items: [
        {
          title: 'Aysel Kərimova · AzərTech MMC',
          detail: 'Sifarişlərimiz vaxtında çatdırıldı və ERP inteqrasiyası komandamızın işini ikiqat sürətləndirdi.',
        },
        {
          title: 'Rauf Əliyev · Xəzər İnşaat',
          detail: 'Peşəkar yanaşma və operativ texniki dəstək üçün təşəkkür edirik.',
        },
      ],
    },
  },
  {
    type: 'faq',
    label: 'Tez-tez verilən suallar',
    description: 'Sual-cavab bölməsi',
    defaultProps: {
      heading: 'Tez-tez verilən suallar',
      subheading: 'Ən çox maraq doğuran mövzulara qısa cavablar',
      items: [
        { title: 'Çatdırılma nə qədər vaxt aparır?', detail: 'Bakı şəhəri üzrə 2–4 saat, regionlara 1–2 iş günü.' },
        { title: 'Köçürmə yolu ilə ödəniş mümkündür?', detail: 'Bəli, bütün korporativ sifarişlər üçün rəsmi elektron qaimə təqdim olunur.' },
      ],
    },
  },
  {
    type: 'reservation',
    label: 'Rezervasiya / Görüş',
    description: 'Onlayn sifariş və ya masa rezervasiyası formu',
    defaultProps: {
      heading: 'Onlayn konsultasiya sifariş et',
      subheading: 'Mütəxəssisimiz 15 dəqiqə ərzində sizinlə əlaqə saxlasın',
      ctaLabel: 'Müraciət göndər',
    },
  },
  {
    type: 'contact',
    label: 'Əlaqə',
    description: 'Ünvan, telefon və iş saatları',
    defaultProps: {
      heading: 'Bizimlə əlaqə',
      subheading: 'Nizami küç. 94, Bakı · +994 12 404 55 00 · info@bakuelektronika.az',
    },
  },
  {
    type: 'social',
    label: 'Sosial Şəbəkələr',
    description: 'Instagram, WhatsApp, LinkedIn bağlantıları',
    defaultProps: {
      heading: 'Bizi sosial şəbəkələrdə izləyin',
      subheading: '@bakuelektronika.az · Yeni kampaniyalar və elanlar',
    },
  },
  {
    type: 'footer',
    label: 'Footer (Altlıq)',
    description: 'Müəllif hüquqları və əsas keçidlər',
    defaultProps: {
      heading: '© 2025 Bakı Elektronika MMC',
      subheading: 'Bütün hüquqlar qorunur · Web Onlive ilə hazırlanıb',
    },
  },
];

export const INITIAL_PAGE_BLOCKS: PageBlock[] = [
  {
    id: 'blk-hero-1',
    type: 'hero',
    visible: true,
    props: { ...BLOCK_CATALOG[0].defaultProps },
  },
  {
    id: 'blk-services-1',
    type: 'services',
    visible: true,
    props: { ...BLOCK_CATALOG[2].defaultProps },
  },
  {
    id: 'blk-stats-1',
    type: 'stats',
    visible: true,
    props: { ...BLOCK_CATALOG[4].defaultProps },
  },
  {
    id: 'blk-contact-1',
    type: 'contact',
    visible: true,
    props: { ...BLOCK_CATALOG[9].defaultProps },
  },
  {
    id: 'blk-footer-1',
    type: 'footer',
    visible: true,
    props: { ...BLOCK_CATALOG[11].defaultProps },
  },
];
