// Firebase discovery loads every export. A deployed Off Grids worker only needs
// its small module, rather than the entire generation/voice/document pipeline.
const offGridTargets = new Set([
  'offGridCommand', 'offGridDirectory', 'offGridMedia', 'offGridShare', 'syncOffGridSpots',
]);
const alterEgoTargets = new Set(['createAlterEgoSession','askAlterEgo','saveAlterEgoInterview','completeAlterEgoInterview','generateAlterEgoSouvenir','readAlterEgoSession','retryAlterEgoEmail','deleteAlterEgoSession','cleanupAlterEgoSessions']);
const smallModules: Record<string, string> = { boardSoul: './board-soul', cleanupDeletedBoardSoul: './board-soul', mastermindBuilder: './mastermind-builder', runMastermindBuild: './mastermind-builder', translateBoard: './translate-board', translateLiveCard: './translate-live-card' };
const smallModule = smallModules[process.env.FUNCTION_TARGET || ''];
module.exports = ['mastermindReview','runMastermindJob','maintainMastermindReviews'].includes(process.env.FUNCTION_TARGET || '') ? require('./mastermind-functions') : ['interviewCard','runInterviewJob','recoverInterviewJobs'].includes(process.env.FUNCTION_TARGET || '') ? require('./interview-functions') : process.env.FUNCTION_TARGET === 'alterEgoShare' ? require('./alter-ego-sharing') : ['alterEgoBoardCards','retryAlterEgoPublications','cleanupAlterEgoBoardCards'].includes(process.env.FUNCTION_TARGET || '') ? require('./alter-ego-board-cards') : process.env.FUNCTION_TARGET === 'talkingCardTransfer' ? require('./talking-card-transfer') : alterEgoTargets.has(process.env.FUNCTION_TARGET || '') ? require('./alter-ego-functions')
  : process.env.FUNCTION_TARGET === 'sponsorEmailRedirect' ? require('./sponsor-email-tracking')
  : process.env.FUNCTION_TARGET === 'uploadSponsorBanner' ? require('./sponsor-banner-upload')
  : ['createQrLink', 'qrLinkRedirect'].includes(process.env.FUNCTION_TARGET || '')
  ? require('./qr-links') : smallModule ? require(smallModule) : offGridTargets.has(process.env.FUNCTION_TARGET || '')
  ? require('./off-grids') : require('./index');
export {};
