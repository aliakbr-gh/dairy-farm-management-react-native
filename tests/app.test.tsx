import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import App from '../App';
import { pickTextFile, saveTextFile, writeSafetyCopy } from '../src/backup/files';
import { openDriver } from '../src/db/driver';

const tap = async (name: string | RegExp, role = 'button', index = 0) =>
  fireEvent.press((await screen.findAllByRole(role as 'button', { name }))[index]);
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
const start = async () => {
  await render(<App />);
  await screen.findByText('Your farm today');
};
const addAnimal = async (tag: string) => {
  await tap('Add animal');
  await type('Tag number', tag);
  await tap('Save');
  await waitFor(() => expect(screen.queryByLabelText('Tag number')).toBeNull());
};

it('refuses an animal without a tag, then saves it and counts it', async () => {
  await start();
  await tap('Add animal');
  await tap('Save');
  await screen.findByText('Tag number is required.');
  await type('Tag number', 'C-1');
  await tap('Save');
  await waitFor(() => expect(screen.queryByText('Start by adding your first animal.')).toBeNull());
});

it('switches to Urdu and back at once', async () => {
  await start();
  await tap(/^Settings/);
  await tap('اردو', 'radio');
  await screen.findByText('زبان');
  await tap('English', 'radio');
  await screen.findByText('Language');
});

it('saves a backup, and refuses a damaged one without touching the data', async () => {
  await start();
  await addAnimal('C-1');
  await tap(/^Settings/);
  await tap(/Backup and restore/);
  await tap('Save backup file');
  await screen.findByText(/Last backup:/);
  const content = (saveTextFile as jest.Mock).mock.calls[0][1] as string;
  expect(JSON.parse(content).tables.animals.rows).toHaveLength(1);

  (pickTextFile as jest.Mock).mockResolvedValueOnce(content.slice(0, -5));
  await tap('Restore from file');
  await screen.findByText(/damaged or incomplete/);
  expect(writeSafetyCopy).not.toHaveBeenCalled();

  (pickTextFile as jest.Mock).mockResolvedValueOnce(content);
  await tap('Restore from file');
  await screen.findByText(/It holds: animals 1/);
  await tap('Restore');
  await screen.findByText('Data restored');
  expect(writeSafetyCopy).toHaveBeenCalledTimes(1);
});

it('explains a database that will not open, and can try again', async () => {
  (openDriver as jest.Mock).mockRejectedValueOnce(new Error('disk'));
  await render(<App />);
  await screen.findByText('The farm data could not be opened.');
  await screen.findByText('فارم کا ڈیٹا نہیں کھل سکا۔');
  await tap(/Try again/);
  await screen.findByText('Your farm today');
});
