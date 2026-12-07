// Handle the toolbar gesture so Chrome grants activeTab on the selected lesson.
// Clear the automatic side-panel behavior persisted by earlier installations.
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: false}).catch(console.error)
chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.open({windowId: tab.windowId}).catch(console.error)
})
