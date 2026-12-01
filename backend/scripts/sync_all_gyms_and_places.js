import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import prisma from '../src/prisma.js';
import {
  buildGoogleMapsListingUrl,
  fetchFreshPlacesDataForGym,
  isPlacesApiConfigured,
  isSharedStockUrl,
} from '../src/services/googlePlacesService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const INITIAL_13_JAIPUR_GYMS = [
  {
    name: 'K.G.F Gym and Fitness',
    address: 'Near JECRC University, Kamal Boys Hostel Road, Sitapura',
    city: 'Jaipur',
    latitude: 26.775672,
    longitude: 75.878738,
    contactNumber: '+91 98290 11201',
    openingHours: '05:30 AM - 10:00 PM',
    description: 'Strength conditioning, bodybuilding, and functional fitness facility serving students and residents near JECRC University, Sitapura.',
  },
  {
    name: 'Fitness Factory Elite',
    address: 'Sitapura Industrial Area, Tonk Road',
    city: 'Jaipur',
    latitude: 26.776503,
    longitude: 75.835468,
    contactNumber: '+91 98290 11202',
    openingHours: '06:00 AM - 10:00 PM',
    description: 'Modern strength floor, commercial cardio line, and personal training hub in Sitapura, Jaipur.',
  },
  {
    name: 'RJ Fitness Club',
    address: 'Kumbha Marg, Sector 8, Pratap Nagar',
    city: 'Jaipur',
    latitude: 26.806636,
    longitude: 75.827838,
    contactNumber: '+91 98290 11203',
    openingHours: '05:30 AM - 10:30 PM',
    description: 'Full-service neighborhood gym offering weight training, group fitness classes, and transformation coaching in Pratap Nagar.',
  },
  {
    name: 'Kamal Fitness',
    address: 'Near Khoosar, Sitapura Industrial Area',
    city: 'Jaipur',
    latitude: 26.7742,
    longitude: 75.8408,
    contactNumber: '+91 98290 11204',
    openingHours: '06:00 AM - 09:30 PM',
    description: 'Dedicated strength and hypertrophy training studio equipped with free weights, cable crossovers, and cardio machines.',
  },
  {
    name: 'VKF Gym and Fitness Club',
    address: '102, Sachivalay Nagar, Sitapura',
    city: 'Jaipur',
    latitude: 26.7689,
    longitude: 75.8421,
    contactNumber: '+91 98290 11205',
    openingHours: '05:30 AM - 10:00 PM',
    description: 'Community fitness club focused on structured weight loss, muscle building, and beginner-friendly coaching in Sachivalay Nagar.',
  },
  {
    name: 'Gym House',
    address: 'Sitapura Industrial Area',
    city: 'Jaipur',
    latitude: 26.7782,
    longitude: 75.8473,
    contactNumber: '+91 98290 11206',
    openingHours: '06:00 AM - 10:00 PM',
    description: 'Spacious workout studio with dedicated free-weight bays, cardio treadmills, and functional athletic turf.',
  },
  {
    name: 'Paradise Gym',
    address: 'Goner Road Mod, Near Chokhi Dhani, Sitapura',
    city: 'Jaipur',
    latitude: 26.767587,
    longitude: 75.836112,
    contactNumber: '+91 98290 11207',
    openingHours: '05:30 AM - 10:00 PM',
    description: 'Accessible fitness center near Chokhi Dhani offering heavy resistance equipment, dumbbells, and guided fat-loss sessions.',
  },
  {
    name: 'Pure Fitness Jaipur',
    address: '15A, Narayan Vihar, Gopalpura Bypass Road',
    city: 'Jaipur',
    latitude: 26.877851,
    longitude: 75.717082,
    contactNumber: '+91 98290 11208',
    openingHours: '06:00 AM - 10:00 PM',
    description: 'Fitness and lifestyle training space featuring cardio conditioning, functional equipment, and customized workout guidance.',
  },
  {
    name: 'Rock Gym',
    address: '448, Katewa Nagar, Devi Nagar, Shyam Nagar',
    city: 'Jaipur',
    latitude: 26.896477,
    longitude: 75.770628,
    contactNumber: '+91 98290 11209',
    openingHours: '05:30 AM - 10:30 PM',
    description: 'Old-school iron and modern cable training center in Shyam Nagar built for dedicated strength athletes.',
  },
  {
    name: 'Cross Fit GYM',
    address: 'B-6, Royal Mart, NRI Colony Road, Ramnagariya, Jagatpura',
    city: 'Jaipur',
    latitude: 26.835955,
    longitude: 75.834885,
    contactNumber: '+91 98290 11210',
    openingHours: '06:00 AM - 10:00 PM',
    description: 'High-intensity functional training, kettlebell circuits, Olympic lifting rigs, and metabolic conditioning in Jagatpura.',
  },
  {
    name: 'R M Fitness',
    address: 'Ramchandrapura Industrial Area, Near Poornima University, Vidhani',
    city: 'Jaipur',
    latitude: 26.7695,
    longitude: 75.8512,
    contactNumber: '+91 98290 11211',
    openingHours: '05:30 AM - 10:00 PM',
    description: 'Student and youth-focused gym near Poornima University offering strength machines, cardio floor, and trainer support.',
  },
  {
    name: 'Arya Gym',
    address: 'Saraswati Vihar, Sitapura Industrial Area',
    city: 'Jaipur',
    latitude: 26.7749,
    longitude: 75.8445,
    contactNumber: '+91 98290 11212',
    openingHours: '06:00 AM - 09:30 PM',
    description: 'Trusted local fitness club in Sitapura with balanced strength, barbell racks, and general conditioning programs.',
  },
  {
    name: 'Shree Shyam Fitness Centre',
    address: 'Mahalakshmi Tower, Near Bhanu Hospital, Sitapura Industrial Area',
    city: 'Jaipur',
    latitude: 26.7751,
    longitude: 75.8389,
    contactNumber: '+91 98290 11213',
    openingHours: '05:30 AM - 10:00 PM',
    description: 'Multi-level gym facility near Bhanu Hospital featuring cardio section, weight racks, and supportive coaching staff.',
  },
];

async function main() {
  console.log('--- GymConnect Gym Listings & Google Place Sync ---');

  const facilities = await prisma.facility.findMany();
  const salt = await bcrypt.genSalt(10);
  const hashedOwnerPass = await bcrypt.hash('GymOwner@123', salt);

  // 1. Ensure all 13 initial named Jaipur gyms exist in DB without fake stock photos
  let addedCount = 0;
  for (const spec of INITIAL_13_JAIPUR_GYMS) {
    const existing = await prisma.gym.findFirst({
      where: {
        name: { equals: spec.name, mode: 'insensitive' },
      },
    });

    if (existing) {
      console.log(`[Exists] "${existing.name}" (${existing.id})`);
      continue;
    }

    const slug = spec.name.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').slice(0, 24);
    const ownerEmail = `owner.${slug}@jaipurgyms.local`;

    const owner = await prisma.user.upsert({
      where: { email: ownerEmail },
      update: {},
      create: {
        email: ownerEmail,
        password: hashedOwnerPass,
        name: `${spec.name} Management`,
        role: 'GYM_OWNER',
        isApproved: true,
        avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(spec.name)}`,
      },
    });

    const mapsLink = buildGoogleMapsListingUrl(spec);

    const created = await prisma.gym.create({
      data: {
        ownerId: owner.id,
        name: spec.name,
        description: spec.description,
        address: spec.address,
        city: spec.city,
        latitude: spec.latitude,
        longitude: spec.longitude,
        contactNumber: spec.contactNumber,
        email: `info@${slug}.in`,
        openingHours: spec.openingHours,
        logo: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(spec.name)}`,
        coverImage: null, // Never assign generic stock photo placeholders
        googleMapsUri: mapsLink,
        isApproved: true,
        approvalStatus: 'APPROVED',
        isSubscriptionPaid: true,
        trialMonths: 6,
        plans: {
          create: [
            {
              name: 'Monthly Standard Fitness',
              price: 1200,
              durationDays: 30,
              description: 'Full access to workout floor, free weights, and cardio area.',
              features: 'Strength Equipment,Cardio Zone,Locker Access',
            },
            {
              name: 'Quarterly Transformation',
              price: 3200,
              durationDays: 90,
              description: '3-month membership with workout roadmap and form coaching.',
              features: 'Full Gym Access,Workout Roadmap,Trainer Guidance,Locker Access',
            },
          ],
        },
        facilities: {
          create: facilities.slice(0, 4).map((f) => ({ facilityId: f.id })),
        },
      },
    });

    addedCount++;
    console.log(`[Added] "${created.name}" (${created.id})`);
  }

  // 2. Clean shared generic stock coverImage URLs from legacy OSM imports & ensure googleMapsUri exists
  const allGyms = await prisma.gym.findMany({ include: { photos: true } });
  let cleanedStockCovers = 0;
  let updatedMapsLinks = 0;

  for (const gym of allGyms) {
    const updates = {};
    if (gym.coverImage && isSharedStockUrl(gym.coverImage)) {
      updates.coverImage = null;
      cleanedStockCovers++;
    }
    if (!gym.googleMapsUri) {
      updates.googleMapsUri = buildGoogleMapsListingUrl(gym);
      updatedMapsLinks++;
    }

    if (Object.keys(updates).length > 0) {
      await prisma.gym.update({
        where: { id: gym.id },
        data: updates,
      });
    }

    // Remove any shared stock rows from GymPhoto if ever inserted
    for (const p of gym.photos) {
      if (isSharedStockUrl(p.url)) {
        await prisma.gymPhoto.delete({ where: { id: p.id } });
      }
    }
  }

  console.log(`\nSummary: Added ${addedCount} gyms. Cleaned ${cleanedStockCovers} shared stock covers. Set ${updatedMapsLinks} Google Maps links.`);
  console.log(`Total Gyms now in DB: ${allGyms.length}`);

  // 3. If GOOGLE_PLACES_API_KEY is configured, resolve & cache Place IDs for all gyms cleanly
  if (isPlacesApiConfigured()) {
    console.log('\nGOOGLE_PLACES_API_KEY detected! Resolving Place IDs via Google Places API (New)...');
    for (const gym of allGyms) {
      const placesData = await fetchFreshPlacesDataForGym(gym);
      console.log(` -> ${gym.name}: placeId=${placesData.googlePlaceId || 'N/A'}, freshPhotos=${placesData.photos.length}`);
    }
  } else {
    console.log('\nNote: GOOGLE_PLACES_API_KEY is not set in backend/.env. Gyms without owner-uploaded photos will display the neutral fallback + Google Maps listing link until configured.');
  }
}

main()
  .catch((err) => {
    console.error('Sync script failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
