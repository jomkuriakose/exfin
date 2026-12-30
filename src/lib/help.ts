/**
 * The text of the Help page. Names between ** are what a button, box or page is called in ExFin, letter for letter:
 * a test (`tests/help.test.ts`) fails if one of them no longer exists.
 * @module
 */
/** One topic of the Help page. */
export interface Topic {
  /** Its place in the address: #/help/id */
  id: string;
  title: string;
  /** Things to do, or facts, each on its own. */
  points: string[];
  /** The page it is about, and that page's name in the menu. */
  to?: [page: string, label: string];
}
/** Everything the Help page says, by heading. */
export const HELP: { heading: string; topics: Topic[] }[] = [
  {
    heading: 'Start',
    topics: [
      {
        id: 'start',
        title: 'First steps',
        points: [
          'Choose your main currency. No account is needed.',
          'On **Accounts**, press **Add account** for your bank, cash or card, with the balance it has now.',
          'Large amounts are written as 1,00,00,000. For 10,000,000, change **Commas in amounts** in Settings.',
          'Press + (**Add transaction** on a computer) each time you spend or receive money.',
          'On **Security**, press **Get my recovery words** and write the 12 words on paper. Without them, nobody can open your backups or add a new device, not even whoever runs ExFin.',
        ],
        to: ['accounts', 'Accounts'],
      },
      {
        id: 'install',
        title: 'Put ExFin on your phone',
        points: [
          'Android: open ExFin in Chrome, then **Settings** and **Install**. If the button is not there, use Chrome’s menu and Add to Home screen.',
          'iPhone and iPad: in Safari, tap Share, then Add to Home Screen. Do this before adding data, because the installed app keeps its own.',
          'It then opens without internet too.',
        ],
        to: ['settings', 'Settings'],
      },
      {
        id: 'view',
        title: 'Simple or complete, designs and colours',
        points: [
          'In **Settings**, **How much ExFin shows** switches between **Basic** and **Everything**. Basic leaves out forecast, investments, retirement and rules. Nothing is deleted.',
          'Also in Settings, **Design and colours** opens the Appearance page: light or dark, 16 designs, and the colours. The logo takes the same colours.',
          'On Android, the strip below the installed app takes the colour of your design too, within a day or two. To have it at once: open chrome://webapks in Chrome, press Update below ExFin, open ExFin, then close it completely and wait a few minutes.',
          'With **Same as device**, that strip gets its colour once your phone has stayed light or dark for three days. If your phone changes with the time of day, the strip stays plain white or dark grey.',
          'The strip can also be see-through, with an experiment in Chrome. In ExFin on your phone, open Appearance and look for **Make the strip see-through** below **Strip at the bottom**.',
          '**All 348 combinations** has every combination of a Japanese book of colours from 1933. Search by number, or by names such as blue ocher.',
          'Looking for an option? Type a word such as “currency” in the search box of the menu. On a phone, it is under More.',
          'With a keyboard, press Ctrl and K (on a Mac, Command and K) to find a page, an action or a transaction.',
        ],
        to: ['settings', 'Settings'],
      },
    ],
  },
  {
    heading: 'Every day',
    topics: [
      {
        id: 'transactions',
        title: 'Expenses, income and transfers',
        points: [
          'Enter an amount and a description. The other boxes are optional.',
          'Choose the account the money came from, so that its balance stays right. Without one, the entry counts as spending or income but changes no balance.',
          'Tags say what the money was for, such as Food. Tags can be inside each other, such as Food / Groceries.',
          'Each tag has a symbol that fits its name. To change it, open the tag on **Tags**.',
          '**Split across several accounts** is for one payment from two places, such as part cash and part card.',
          '**Split across several tags** divides one amount, for example a shop with both food and medicine.',
          'A transfer between your own accounts is neither spending nor income.',
          '**Add several** enters many at once. **Filters** and the search box find old ones.',
          'Deleted something by mistake? Press Undo in the message at the bottom.',
        ],
        to: ['transactions', 'Transactions'],
      },
      {
        id: 'receipts',
        title: 'Receipts',
        points: [
          'In a transaction, press **More details**, then **Take a photo** or **Choose from gallery or files**.',
          'Drag the corners around the receipt, press **Turn** if it is on its side, then **Use this**.',
          'ExFin makes the picture smaller and removes the place and time the camera stored in it.',
        ],
      },
      {
        id: 'repeat',
        title: 'Rent, salary and other things that repeat',
        points: [
          'Choose how often in the **Repeat** box when you add the transaction. **Another interval…** takes any number of days, weeks, months or years.',
          'On **Repeating** you can see what is due, and **Skip**, **Edit** or **Stop** it.',
          '**What repeating payments cost** adds them up for a week, a month, a year or another cycle.',
          'One that belongs to a joint group is shared by everyone in it. More about that below, under joint groups.',
        ],
        to: ['recurring', 'Repeating'],
      },
      {
        id: 'budgets',
        title: 'Budgets',
        points: [
          'Press **Add budget**, and choose a tag, an amount, and week, month or year.',
          'Home warns you at 90% and when a budget is over.',
          'Is it for everyone in a joint group? Choose the group under **Belongs to**.',
          'Press **Add target** to choose what to save or invest each week, month or year. ExFin shows how much is still to go.',
          'Paid on the 25th? Change **Month starts on day** in Settings.',
        ],
        to: ['budgets', 'Budgets'],
      },
      {
        id: 'balance',
        title: 'The balance is not right',
        points: [
          'Open the account and press **Correct balance**. Type what the bank says, and ExFin adds the difference.',
          'The difference does not count as spending or income.',
        ],
        to: ['accounts', 'Accounts'],
      },
      {
        id: 'import',
        title: 'Bank statements and spreadsheets',
        points: [
          'Download a CSV, OFX, QFX or QIF file from your bank, and choose it under **Import a bank statement**.',
          'You see everything before it is added. Rows you imported before are left out.',
          '**Download CSV** saves all your transactions for a spreadsheet. That file is not encrypted.',
        ],
        to: ['import', 'Import and export'],
      },
    ],
  },
  {
    heading: 'With other people',
    topics: [
      {
        id: 'split',
        title: 'Split a bill',
        points: [
          'Press **Split a bill** on **Shared**. Friends don’t need ExFin: add a name. **Shared** lists your groups, activities and all bills you share.',
          'Split equally, by amount, percent, shares, adjustment, or item by item.',
          'By amount or percent, type only the ones you know. The rest is shared by the others, and what you typed stays.',
          'Several people can have paid, each a different amount: press **+ also paid** beside a name. Someone with no part in the bill can have paid too.',
          'Did you pay from two accounts? **Split across several accounts** keeps them apart. Friends see how much you paid, never from which account.',
          '**People** shows what each person owes you, and what you owe them. Press a name for the bills behind it.',
          '**Settle up** records that someone paid you back. ExFin does not move any money.',
          '**Send reminder** and **Share summary** write a message for you to send.',
        ],
        to: ['shared', 'Shared'],
      },
      {
        id: 'activities',
        title: 'Activities and groups',
        points: [
          'Use **Add group** for people you often share with, such as flatmates. For a family or a couple there is the joint group, explained below.',
          'Use **Add activity** for something you do together: a trip, a birthday, a course. It can have dates and a budget for all of you, and shows what each day cost.',
          'Type the name of a group under **Members** to add everyone in it at once.',
          'For people without ExFin, send a copy: **As PDF** or **As web page**. The copy is not encrypted, and has none of your accounts, tags, notes or receipts.',
        ],
        to: ['shared', 'Shared'],
      },
      {
        id: 'joint',
        title: 'A joint group, for a family or a couple',
        points: [
          'A joint group can pay and share like one more person. Under **Add group**, choose **Joint group**. A group you have now can become one: press **Edit** on its page.',
          'Add a payment for it: on an expense, press the name of the group under **For**. If the group paid it itself, press its name and “paid” too.',
          'Add the group to a bill with friends, beside their names. It takes one share, like a person. A link below the names gives it one share for each of its people instead.',
          'Everyone has the same part of what the group spends, or for example 60 and 40. Your part counts as your own spending.',
          'On **Home**, **Transactions**, **Insights**, **Budgets**, **Repeating** and **Investments**, choose **All mine**, **Without group** or **Whole group**. ExFin remembers it on this device.',
          'If you pay something for the group, it owes you that until you settle up. Don’t you settle up at home? Untick **Keep track of who owes whom** in the group.',
          'People in the group who share with you see everything it pays and shares. A friend with a bill of the group sees only that bill, with the group as one name.',
        ],
        to: ['shared', 'Shared'],
      },
      {
        id: 'jointaccounts',
        title: 'Joint accounts: money that belongs to the group',
        points: [
          'A joint group can have a bank account, a card or cash of its own. Press **Add joint account** on its page. Under **Belongs to** you see whose it is.',
          'Is there an account of yours that you use together? Open it and press **Make it a joint account**. The money in it moves to the group. Your earlier transactions stay yours.',
          'To pay from it, choose it under **From account**. The group paid then, and nobody owes anything for it. Was it only for you? Press **You** under **For**, and you owe it to the group.',
          'Use **Put money in** and **Take money out** for transfers. The page of the group shows how much each person put in.',
          'An income into a joint account is the group’s. Your part of it counts as your income, and your part of the balance is in your net worth.',
          'Everyone in the group who shares with you sees the account and all that goes through it, but never which account of yours the money came from.',
          'One of you can import the statement of the bank. ExFin leaves out what is in the account already.',
          'An account that has been used can’t be deleted, because it belongs to all of you. Press **Archive** instead.',
        ],
        to: ['accounts', 'Accounts'],
      },
      {
        id: 'jointbudgets',
        title: 'Joint budgets: limits and targets for the whole group',
        points: [
          'Press **Add budget** on the page of the group. Choose a category, an amount, and week, month or year. It counts all that the group spends, whoever paid.',
          'The categories belong to the group, such as Groceries or School, and everyone in it uses the same ones. Add them as you go, or on **Tags**.',
          'When you add a payment for the group, choose its category. ExFin fills in the one from the last payment with the same description.',
          'Everyone in the group sees the category. Your own tags stay private. Without a tag of your own, the category counts as yours in your budgets and reports. If you have a tag of the same name, the two count as one.',
          '**Add target** is for saving or investing together. **Save** counts what the joint accounts of the group gain, and **Invest** what the group puts into investments.',
          'Everyone in the group can change its categories and budgets. The others are told about it in ExFin.',
        ],
        to: ['budgets', 'Budgets'],
      },
      {
        id: 'jointrepeats',
        title: 'Repeating payments of the whole group',
        points: [
          'Press **Add repeating payment** on the page of the group, for example for the rent. Or choose how often under **Repeat** in any payment of the group.',
          'Everyone in the group sees it, gets reminders, and can change or stop it. If one of you stops it, it stops for all.',
          'With **Add automatically on the due date**, each payment is added once, by whichever phone opens ExFin first. That phone has to be online, so that it knows what the others have added.',
          'Do you pay it from an account of your own? Choose the account once with **Edit**. Nobody else sees which one it is.',
          'Your part of it is in **Forecast** and in what your repeating payments cost. With **Whole group** you see all of it.',
          'With someone from outside the group in it, the repeating payment is yours alone. The others see each payment once it has been added.',
        ],
        to: ['recurring', 'Repeating'],
      },
      {
        id: 'jointinvestments',
        title: 'Investments that belong to the group',
        points: [
          'Press **Add investment account** on the page of the group. Then press **Add holding** for each share, fund, deposit or piece of gold that you own together.',
          'Everyone in the group sees what it holds, what was paid for it and what it gained, and can change it. Whoever looks up a price enters it with **Update prices**, and all of you have it.',
          'Your part counts in your net worth, on **Investments** and in **Retirement**. With **Whole group** you see all that the group holds.',
          'When the group buys or sells something, or gets a dividend, add a transaction of the type **Investment** from its account. A dividend is an income of the group. Buying and selling is neither spending nor income.',
          'Is there an investment account of yours that you own together? Open it and press **Make it a joint account**. Its holdings move along.',
          'A house, a car or a loan of the group is an account of that type. **Joint accounts** on the page of the group adds up all that the group has and owes.',
        ],
        to: ['investments', 'Investments'],
      },
      {
        id: 'jointactivities',
        title: 'A family in an activity, as one',
        points: [
          'On a trip with another family, each family can take part as one. In the form of the activity, press the name of your joint group. Is the activity there already? Press **Edit** on its page.',
          'A new bill is then split between the families, and anyone who is there alone. Each family counts as one. Tick **Split by the number of people** in the activity if larger families should have a larger share.',
          'Whoever of you pays, for the others your family has paid. The page of the activity shows what one family owes the other.',
          'What your family owes you for it is on the page of your group, with all else that is open between you. The other family doesn’t see it.',
          'The other family joins from its own ExFin, in the same way. A friend without ExFin can stand for a whole family by name.',
          'Everyone in the activity sees the name of your group and who is in it. Its accounts, budgets and other bills stay with the group.',
          'Whoever comes into your group later is in its activities too. Whoever leaves it stays only in those they have bills in.',
        ],
        to: ['shared', 'Shared'],
      },
      {
        id: 'friends',
        title: 'Friends who use ExFin too',
        points: [
          'Both of you sign in on **Account**. Then open the friend on **People**, invite them by email address, and send them the link.',
          'Is your friend new to ExFin? If you run the server, they can start at once. Otherwise its administrator may have to approve them first.',
          'Did a friend send you a link? It opens by itself. In an installed iPhone app, press **Enter an invitation** on **People** and paste it.',
          'You both see and can change the bills you share. Nothing else is shared.',
          'Earlier versions of a bill are kept, and a deleted one can be brought back for 30 days.',
          '**Stop sharing** ends it. Each of you keeps a copy.',
        ],
        to: ['people', 'People'],
      },
      {
        id: 'calendar',
        title: 'Your transactions as a calendar',
        points: [
          'On **Transactions**, switch between **List** and **Calendar**. ExFin remembers which one you like.',
          'Press a day to see its transactions below. The small + on a day adds one for that day. On a phone, press the day first.',
          'The stronger the colour of a day, the more there was. Under **Colour the days by**, choose spending, income, or one of seven others.',
          '**Year** shows twelve months at once. The search and the filters work for the calendar too, for example for one tag or account.',
        ],
        to: ['transactions', 'Transactions'],
      },
      {
        id: 'reminders',
        title: 'The bell: changes, reminders and what is new',
        points: [
          'The bell at the top of each page opens **Notifications**. The number says how many are new.',
          'It shows what friends did with the bills you share, and exactly what they changed. Your own changes are listed too.',
          'Reminders come before a repeating payment is due, when 80% of a budget is used or it is passed, and when a target is not reached shortly before its time is up. Set the day and hour under **Reminders**.',
          'After each update of ExFin, the list says what changed.',
          'The list is kept on this device only.',
        ],
        to: ['notices', 'Notifications'],
      },
      {
        id: 'notifications',
        title: 'Notifications on your phone or computer',
        points: [
          'On **Account**, press **Turn on notifications**, on each device that should have them. You then hear when a friend adds or changes a bill you share, and when a reminder is due, also while ExFin is closed.',
          'On an iPhone or iPad this needs the installed app: in Safari, tap Share, then Add to Home Screen.',
          'On a Mac, also allow your browser under System Settings, Notifications. Chrome, Brave and Edge get notifications only while they are running.',
          'About friends you get one, and no more until you have opened ExFin. None of them ever says who, what or how much.',
        ],
        to: ['account', 'Account'],
      },
    ],
  },
  {
    heading: 'Looking ahead',
    topics: [
      {
        id: 'insights',
        title: 'Insights and forecast',
        points: [
          '**Insights** shows where your money goes, what changed, and payments that keep coming back.',
          '**Forecast** adds up what repeats, and says if an account will run low.',
        ],
        to: ['insights', 'Insights'],
      },
      {
        id: 'planning',
        title: 'Investments and retirement',
        points: [
          'These pages are only in the menu when ExFin shows **Everything**.',
          'You type the prices yourself with **Update prices**. ExFin does not fetch them.',
          'The page of an investment account lists its holdings too.',
          '**Retirement** shows how long your savings last.',
          '**FIRE**, on the same page, works out what to save each month to stop working at an age you choose. It counts inflation, raises, tax and bad years, and gives an example of how to spread your savings.',
          'These are calculations from your own numbers, not financial advice.',
        ],
        to: ['retirement', 'Retirement'],
      },
      {
        id: 'gst',
        title: 'GST for a business in India',
        points: [
          'Turn on **GST** in Settings. Incomes and expenses then have boxes for the rate, invoice and GST number.',
          'The GST page adds it up for a month, quarter or financial year. **Export for a spreadsheet** makes a file for your accountant. ExFin files nothing.',
        ],
        to: ['settings', 'Settings'],
      },
      {
        id: 'tax',
        title: 'Collect what you need for your tax return',
        points: [
          'Give a transaction the tag Tax. It can keep its usual tag too.',
          'Tags inside it, such as Tax / Insurance, get totals of their own.',
          'The **Tax** page shows income, payments and investments of each tax year. Choose under **The tax year begins on** when yours starts.',
          '**Export for a spreadsheet** makes a file for your accountant. ExFin works out no tax and files nothing.',
        ],
        to: ['tax', 'Tax'],
      },
    ],
  },
  {
    heading: 'Devices and safety',
    topics: [
      {
        id: 'devices',
        title: 'Use ExFin on several devices',
        points: [
          'On **Account**, press **Sign in with Google**, then **Save words and turn on**.',
          'Is the account new? The administrator of the server may have to approve you first. Until then, press **Continue offline** and use ExFin on this device.',
          'On the next device, sign in with the same Google account and type your 12 recovery words once.',
          'Lost a phone? Press **I lost a device** on another one. You get new words, and the lost phone is shut out.',
        ],
        to: ['account', 'Account'],
      },
      {
        id: 'backup',
        title: 'Backup and restore',
        points: [
          'Press **Connect Google Drive** on **Backup**. Once is enough for all devices signed in to your account.',
          'Backups are made while ExFin is open, and the newest seven are kept. **Download backup** saves one as a file.',
          '**Delete** beside a backup in Google Drive removes that one for good.',
          'In Chrome or Edge on a computer, **Choose a folder** puts backups in a folder by themselves, also one that Dropbox, OneDrive or iCloud Drive keeps.',
          'On a phone, **Share backup** hands a backup to Files, a cloud app or an email to yourself.',
          'To go back, press **Restore** beside a backup, or choose a file. You need your 12 recovery words on a new device.',
          'If it says Google access has ended, press **Connect again**.',
        ],
        to: ['backup', 'Backup'],
      },
      {
        id: 'lock',
        title: 'Lock ExFin',
        points: [
          '**Turn on app lock** asks for a passphrase of at least 8 characters. Fingerprint or face can be added where the browser allows it. On Android this saves a passkey: choose Google Password Manager if your phone asks where.',
          'ExFin also locks by itself when you have not used it for a while. Choose how long under **Lock after this long without use**. Refreshing the page does not lock it.',
          'Leaving your screen? Press the lock at the top of any page. ExFin locks at once, and opens again on the same page. On an Android phone, Back then closes it.',
          'Forgot the passphrase? Your 12 recovery words let you choose a new one.',
        ],
        to: ['security', 'Security'],
      },
      {
        id: 'offline',
        title: 'Without internet',
        points: [
          'Everything on your device keeps working. Changes are sent when you are online again.',
          'Under **Internet and sync** in Settings you can choose **Work offline**, or **Sync only when I press Sync now**.',
        ],
        to: ['settings', 'Settings'],
      },
      {
        id: 'updates',
        title: 'New versions',
        points: [
          'ExFin says when a new version is ready. **What’s new** lists what it brings. Press **Update now** when it suits you. Your data stays.',
          'On an iPhone and in Safari, a new version can also start by itself when you open ExFin.',
          'This works without an account too. The device only has to be online for a moment while ExFin is open.',
          '**Look for a new version** is in Settings, under **Version**.',
        ],
        to: ['settings', 'Settings'],
      },
    ],
  },
  {
    heading: 'How ExFin is built',
    topics: [
      {
        id: 'built',
        title: 'The parts',
        points: [
          'The app is a web page that your browser keeps, so it opens without internet. All calculations happen on your device.',
          'Your data is stored in the browser, encrypted. That is the main copy.',
          'The server is optional. It passes encrypted changes between your devices and to friends, and can’t read them.',
          'Google does two separate jobs: it says who you are when you sign in, and it can keep your encrypted backups.',
        ],
        to: ['privacy', 'Your data'],
      },
      {
        id: 'ai',
        title: 'Ask an AI app about your money',
        points: [
          'With ExFin’s code on your computer, an app such as Claude can read a backup and answer questions. It can’t change anything.',
          'What the AI app looks up is sent to the company behind it. Nothing is read unless you set this up yourself.',
          'It uses the newest file in your backup folder, or from **Download backup**. The steps are in the README, under Ask an AI app about your money.',
          'Never type your 12 words in a chat. Only the setup, in a terminal you opened yourself, asks for them.',
        ],
        to: ['backup', 'Backup'],
      },
      {
        id: 'encryption',
        title: 'The encryption',
        points: [
          'Each record is locked with AES-256-GCM, a widely used standard that is built into your browser.',
          'The key is made on your device. Your 12 recovery words can unlock it; Google and the server can’t.',
          'Each friend and each shared group has a key of its own, so sharing one thing never opens another.',
          'When someone leaves a group or a device is lost, new keys are made.',
        ],
        to: ['security', 'Security'],
      },
      {
        id: 'limits',
        title: 'What ExFin can’t do',
        points: [
          'It is not connected to banks, and does not fetch share prices or exchange rates.',
          'A reminder that is due while ExFin is closed can come up to 15 minutes late. That a budget has run out is told when something is added, because the server knows nothing about your budgets.',
          'Nobody can recover your data if you lose both your devices and your 12 words.',
          'Encryption does not help if someone can use your unlocked device, or if the website itself is changed by an attacker.',
          'No outside expert has checked its security yet.',
        ],
      },
    ],
  },
];
/** The topics that contain every word looked for. Nothing looked for finds them all. */
export function findHelp(search: string) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return HELP.map(h => ({
    ...h,
    topics: h.topics.filter(t => {
      const text = [h.heading, t.title, ...t.points].join(' ').replaceAll('**', '').toLowerCase();
      return words.every(w => text.includes(w));
    }),
  })).filter(h => h.topics.length);
}
