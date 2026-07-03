const fs = require('fs');
const path = require('path');
const chatJsPath = path.join(__dirname, 'services', 'chat.js');
let code = fs.readFileSync(chatJsPath, 'utf8');

code = code.replace(/const updateAffinity = \(userId, points\) => \{/g, 'const updateAffinity = async (userId, points) => {');
code = code.replace(/db\.prepare\('UPDATE users SET affinity = MIN\(100, affinity \+ \?\) WHERE id = \?'\)\.run\(points, userId\);/g, 
  `const doc = await db.collection('users_xinyan').doc(String(userId)).get();
  if (doc.exists) {
    const currentAffinity = doc.data().affinity || 0;
    await db.collection('users_xinyan').doc(String(userId)).update({ affinity: Math.min(100, currentAffinity + points) });
  }`
);

code = code.replace(/const getOrCreateUser = \(userId\) => \{/g, 'const getOrCreateUser = async (userId) => {');
code = code.replace(/let user = db\.prepare\('SELECT \* FROM users WHERE id = \?'\)\.get\(userId\);/g, 
  `const docRef = db.collection('users_xinyan').doc(String(userId));
  const docSnap = await docRef.get();
  let user = docSnap.exists ? docSnap.data() : null;`
);

code = code.replace(/db\.prepare\(`INSERT INTO users \([\s\S]*?null\n\s+\);\`/g, 
  `const newUser = { 
      id: userId, memory: null, affinity: 0, greeting_enabled: 0, game_state: null, image_quota_count: 0, 
      unlocked_outfits: '["ชุดคุณหนู"]', active_outfit: 'ชุดคุณหนู', gender: 'unknown',
      unlocked_accessories: '["มือเปล่า"]', active_accessory: 'มือเปล่า',
      unlocked_backgrounds: '["จวนขุนนาง"]', active_background: 'จวนขุนนาง',
      custom_title: null, personality_mode: 'tsundere', pet_name: null, pet_type: null, milestone: null
    };
    await docRef.set(newUser);`
);

// We need to replace only specific occurrences for this one
code = code.replace(/let user = getOrCreateUser\(userId\);/g, 'let user = await getOrCreateUser(String(userId));');

// Make sure updateAffinity calls are awaited
code = code.replace(/updateAffinity\(/g, 'await updateAffinity(');
code = code.replace(/const await updateAffinity = async/g, 'const updateAffinity = async'); // Fix definition

// Replace replyText definition
code = code.replace(/const replyText = \(replyContent\) => \{\s+db\.prepare\(`INSERT INTO messages \(user_id, role, content\) VALUES \(\?, 'user', \?\)`\)\.run\(userId, textTrimmed\);\s+db\.prepare\(`INSERT INTO messages \(user_id, role, content\) VALUES \(\?, 'assistant', \?\)`\)\.run\(userId, replyContent\);\s+return \[\{ type: 'text', text: replyContent \}\];\s+\};/g, 
  `const replyText = async (replyContent) => {
    const timestamp = Date.now();
    await db.collection('messages_xinyan').add({ user_id: userId, role: 'user', content: textTrimmed, created_at: timestamp });
    await db.collection('messages_xinyan').add({ user_id: userId, role: 'assistant', content: replyContent, created_at: timestamp + 1 });
    return [{ type: 'text', text: replyContent }];
  };`);

// Await replyText calls
code = code.replace(/return replyText\(/g, 'return await replyText(');

// Now handle general db.prepare updates
// 1. UPDATE users SET xxx = ? WHERE id = ?
code = code.replace(/db\.prepare\('UPDATE users SET (\w+) = \? WHERE id = \?'\)\.run\(([^,]+), userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ $1: $2 });`
);

// 2. UPDATE users SET xxx = ?, yyy = ? WHERE id = ?
code = code.replace(/db\.prepare\('UPDATE users SET (\w+) = \?, (\w+) = \? WHERE id = \?'\)\.run\(([^,]+), ([^,]+), userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ $1: $3, $2: $4 });`
);

// 3. UPDATE users SET game_state = NULL WHERE id = ?
code = code.replace(/db\.prepare\('UPDATE users SET game_state = NULL WHERE id = \?'\)\.run\(userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ game_state: null });`
);

// 4. UPDATE users SET greeting_enabled = 1 WHERE id = ?
code = code.replace(/db\.prepare\('UPDATE users SET greeting_enabled = 1 WHERE id = \?'\)\.run\(userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ greeting_enabled: 1 });`
);
code = code.replace(/db\.prepare\('UPDATE users SET greeting_enabled = 0 WHERE id = \?'\)\.run\(userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ greeting_enabled: 0 });`
);

// 5. SELECT xxx FROM users WHERE id = ?
code = code.replace(/const (\w+) = db\.prepare\('SELECT (\w+) FROM users WHERE id = \?'\)\.get\(userId\);/g, 
  `const snap_$1 = await db.collection('users_xinyan').doc(String(userId)).get();
    const $1 = snap_$1.exists ? snap_$1.data() : null;`
);

// 6. INSERT INTO messages
code = code.replace(/db\.prepare\(`INSERT INTO messages \(user_id, role, content\) VALUES \(\?, 'user', \?\)`\)\.run\(userId, textTrimmed\);/g, 
  `await db.collection('messages_xinyan').add({ user_id: userId, role: 'user', content: textTrimmed, created_at: Date.now() });`
);
code = code.replace(/db\.prepare\(`INSERT INTO messages \(user_id, role, content\) VALUES \(\?, 'assistant', \?\)`\)\.run\(userId, (.*?)\);/g, 
  `await db.collection('messages_xinyan').add({ user_id: userId, role: 'assistant', content: $1, created_at: Date.now() });`
);

// 7. INSERT INTO reminders
code = code.replace(/db\.prepare\('INSERT INTO reminders \(user_id, message, remind_at\) VALUES \(\?, \?, \?\)'\)\.run\(userId, remindMsg, remindAtStr\);/g, 
  `await db.collection('reminders_xinyan').add({ user_id: userId, message: remindMsg, remind_at: remindAtStr });`
);

// 8. db.prepare('SELECT role, content FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 10').all(userId)
code = code.replace(/db\.prepare\('SELECT role, content FROM messages WHERE user_id = \? ORDER BY id DESC LIMIT 10'\)\.all\(userId\);/g, 
  `(await db.collection('messages_xinyan').where('user_id', '==', userId).orderBy('created_at', 'desc').limit(10).get()).docs.map(d => d.data());`
);
code = code.replace(/const rows = (.*);\s*const history = rows\.reverse\(\);/g, 
  `const rows = $1;
  const history = rows.reverse();`
);

// 9. Fix some leftovers
code = code.replace(/db\.prepare\('UPDATE users SET unlocked_outfits = \? WHERE id = \?'\)\.run\(JSON\.stringify\(unlocked\), userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ unlocked_outfits: JSON.stringify(unlocked) });`
);
code = code.replace(/db\.prepare\('UPDATE users SET active_outfit = \? WHERE id = \?'\)\.run\(targetOutfit, userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ active_outfit: targetOutfit });`
);
code = code.replace(/db\.prepare\('UPDATE users SET unlocked_accessories = \? WHERE id = \?'\)\.run\(JSON\.stringify\(unlocked\), userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ unlocked_accessories: JSON.stringify(unlocked) });`
);
code = code.replace(/db\.prepare\('UPDATE users SET active_accessory = \? WHERE id = \?'\)\.run\(target, userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ active_accessory: target });`
);
code = code.replace(/db\.prepare\('UPDATE users SET unlocked_backgrounds = \? WHERE id = \?'\)\.run\(JSON\.stringify\(unlocked\), userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ unlocked_backgrounds: JSON.stringify(unlocked) });`
);
code = code.replace(/db\.prepare\('UPDATE users SET active_background = \? WHERE id = \?'\)\.run\(target, userId\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ active_background: target });`
);
code = code.replace(/db\.prepare\('UPDATE users SET game_state = \? WHERE id = \?'\)\.run\(\s*(.*?),\s*userId\s*\);/g, 
  `await db.collection('users_xinyan').doc(String(userId)).update({ game_state: $1 });`
);

// 10. Await handleRpgCommand
code = code.replace(/const rpgResponse = handleRpgCommand\(userId, textTrimmed, user\);/g, 
  `const rpgResponse = await handleRpgCommand(userId, textTrimmed, user);`
);

fs.writeFileSync(chatJsPath, code, 'utf8');
console.log('Script executed successfully');
