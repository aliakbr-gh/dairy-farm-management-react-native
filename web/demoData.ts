import type { Database } from '../src/db/database';
import { addPayment, createInvoice, saveContact, saveMilkSale } from '../src/features/accounts';
import { saveAnimal, saveShed } from '../src/features/animals';
import { recordBreeding, startProtocol } from '../src/features/breeding';
import { saveAttendance, saveEmployee, savePayslip, saveTask } from '../src/features/employees';
import { applyRation, saveRation } from '../src/features/feeding';
import { saveHealth } from '../src/features/health';
import { saveMilkSheet } from '../src/features/milk';
import { saveSettings } from '../src/features/settings';
import { addMovement, saveAsset, saveItem } from '../src/features/stock';
import { addDays, monthOf } from '../src/utils/dates';

/** Made-up records that touch every module. */
export async function fillWithDemoData(db: Database, on: string) {
  const ago = (days: number) => addDays(on, -days);
  await saveSettings(db, { farmName: 'Green Valley Dairy', milkRate: '210' });
  const milkers = await saveShed(db, { name: 'Milking shed', capacity: 20 });
  const dry = await saveShed(db, { name: 'Dry pen' });
  const names = ['Rani', 'Bijli', 'Moti', 'Heera', 'Chandni', 'Noor'];
  const cows: number[] = [];
  for (const [i, name] of names.entries()) {
    const id = await saveAnimal(db, {
      tag: `C-${101 + i}`, name, species: i > 3 ? 'buffalo' : 'cow', sex: 'female', breed: i > 3 ? 'Nili-Ravi' : 'Sahiwal',
      birth_date: ago(1500 + i * 90), shed_id: i < 5 ? milkers : dry,
    }, on);
    cows.push(id);
    await recordBreeding(db, { animal_id: id, type: 'calving', date: ago(240 - i * 20), calves: i < 2 ? [{ tag: `K-${i + 1}`, sex: 'female' }] : [] }, on);
  }
  const pregnant = await saveAnimal(db, { tag: 'C-107', name: 'Sona', species: 'cow', sex: 'female', birth_date: ago(1100), shed_id: dry }, on);
  await recordBreeding(db, { animal_id: pregnant, type: 'insemination', date: ago(275), sire: 'HF-220', cost: 1500 }, on);
  await recordBreeding(db, { animal_id: pregnant, type: 'pregnancy_check', date: ago(225), result: 'pregnant' }, on);
  await recordBreeding(db, { animal_id: cows[0], type: 'insemination', date: ago(50) }, on);
  await recordBreeding(db, { animal_id: cows[1], type: 'heat', date: ago(20) }, on);
  await startProtocol(db, cows[2], 'ovsynch', ago(8));
  await saveHealth(db, { animal_id: cows[3], type: 'treatment', title: 'Mastitis', date: ago(2), medicine: 'Antibiotic', cost: 2200, withdrawal_until: addDays(on, 3) }, on);
  await saveHealth(db, { animal_id: cows[0], type: 'vaccination', title: 'FMD', date: ago(180), next_due_date: addDays(on, 4) }, on);
  for (let day = 20; day >= 0; day--) {
    for (const session of ['morning', 'evening'] as const) {
      await saveMilkSheet(db, ago(day), session, cows.map((animal_id, i) => ({
        animal_id, liters: 6 + i * 0.7 + ((day * 7 + i * 3) % 5) * 0.4, fat: day === 1 ? 3.8 + i * 0.3 : null,
      })), on);
    }
  }
  const wanda = await saveItem(db, { name: 'Wanda', category: 'feed', unit: 'kg', min_quantity: 200 });
  const silage = await saveItem(db, { name: 'Silage', category: 'feed', unit: 'kg', min_quantity: 300 });
  await addMovement(db, { item_id: wanda, type: 'purchase', date: ago(12), quantity: 250, unit_price: 95 }, on);
  await addMovement(db, { item_id: silage, type: 'purchase', date: ago(12), quantity: 2500, unit_price: 14 }, on);
  const ration_id = await saveRation(db, { name: 'Milking cows', items: [{ item_id: wanda, quantity: 4 }, { item_id: silage, quantity: 18 }] });
  for (let day = 3; day >= 0; day--) {
    await applyRation(db, { date: ago(day), shed_id: milkers, ration_id, animal_count: 6 }, on);
  }
  await saveAsset(db, { name: 'Milk chiller', price: 85000, purchase_date: ago(100), service_interval_days: 90 });
  const shop = await saveContact(db, { name: 'City Milk Shop', phone: '0300 0000000' });
  for (let day = 6; day >= 0; day--) {
    await saveMilkSale(db, { date: ago(day), contact_id: shop, liters: 60, rate: 210 });
  }
  const invoice_id = await createInvoice(db, { contact_id: shop, date: ago(20), due_date: ago(5), items: [{ description: 'Milk', quantity: 100, rate: 210 }] });
  await addPayment(db, { invoice_id, date: ago(10), amount: 9000 });
  const aslam = await saveEmployee(db, { name: 'Aslam', role: 'Milker', wage_type: 'monthly', wage: 35000 });
  const bilal = await saveEmployee(db, { name: 'Bilal', role: 'Feeder', wage_type: 'daily', wage: 1200 });
  await saveAttendance(db, on, [{ employee_id: aslam, status: 'present', hours: 8 }, { employee_id: bilal, status: 'half', hours: 4 }], on);
  await savePayslip(db, { employee_id: aslam, month: monthOf(on), bonus: 2000 }, on);
  await saveTask(db, { title: 'Clean water tanks', employee_id: bilal, due_date: on });
}
