// The signed-in client resolves the actor. No client supplied user authority.
function requestClubSchedule(action_name,args={}) {
  return window.TennisNoteDataClient.rpc("tn_club_schedule",{action_name,args},{requireCurrentSession:true});
}
