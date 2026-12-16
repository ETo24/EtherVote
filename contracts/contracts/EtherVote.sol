// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title  EtherVote 2.0
 * @notice One contract that manages many independent elections, their candidates, voting sessions,
 *         eligibility lists, votes and SHA-256 integrity commitments.
 *
 * Design rules (see docs/SMART_CONTRACT.md):
 *  - One vote per wallet per ELECTION, no matter how many sessions the election has.
 *    Opening another session never resets `hasVoted`.
 *  - A vote is accepted only when the election is OPEN, the chosen session is OPEN, and the
 *    current block time is inside both the election window and the session window.
 *  - REGISTERED_WALLET elections only accept wallets the administrators registered on-chain.
 *  - Only the owner or an owner-appointed administrator can manage elections or submit
 *    integrity commitments. Ownership transfer is two-step.
 *  - Integrity commitments are append-only SHA-256 digests; they can never be overwritten.
 *  - Ballots are PUBLIC: the candidate a wallet chose is visible on-chain (no secret ballot).
 *  - The contract holds no Ether and makes no external calls (no reentrancy surface).
 */
contract EtherVote {
    // ------------------------------------------------------------------ types

    enum Status {
        DRAFT,
        SCHEDULED,
        OPEN,
        PAUSED,
        CLOSED,
        FINALIZED
    }

    enum EligibilityMode {
        OPEN_WALLET,
        REGISTERED_WALLET
    }

    struct Election {
        uint256 id;
        bytes32 metadataHash; // SHA-256 of the canonical off-chain metadata (title, description, ...)
        uint64 startTime; // unix seconds (UTC)
        uint64 endTime; // unix seconds (UTC)
        uint64 createdAt;
        uint64 finalizedAt;
        uint64 createdBlock;
        EligibilityMode mode;
        Status status;
        address createdBy;
        uint32 candidateCount; // candidate ids issued (removed ones included)
        uint32 activeCandidateCount;
        uint32 sessionCount;
        uint32 commitmentCount;
        uint256 totalVotes;
        uint256 registeredVoterCount;
    }

    struct Candidate {
        uint256 id;
        bytes32 metadataHash; // SHA-256 of the canonical candidate metadata (name, description, image)
        bool active;
        uint256 votes;
    }

    struct Session {
        uint256 id;
        uint256 electionId;
        bytes32 metadataHash; // SHA-256 of the canonical session metadata (title, description)
        uint64 startTime;
        uint64 endTime;
        uint64 createdAt;
        Status status;
        address createdBy;
        uint256 votes;
    }

    struct Commitment {
        uint256 version; // 1, 2, 3 ... per election
        uint256 sessionId; // 0 = whole election
        bytes32 sha256Hash; // SHA-256 digest of the canonical record document
        uint256 recordCount;
        uint256 upToBlock; // only votes mined in blocks <= upToBlock are covered
        uint64 timestamp;
        uint64 blockNumber;
        address submittedBy;
    }

    // ------------------------------------------------------------------ constants

    uint256 public constant MAX_CANDIDATES = 100;
    uint256 public constant MAX_BATCH = 200;

    // ------------------------------------------------------------------ storage

    address public owner;
    address public pendingOwner;
    mapping(address => bool) private _admins;
    address[] private _adminList;

    uint256 public electionCount;
    uint256 public sessionCount;

    mapping(uint256 => Election) private _elections;
    mapping(uint256 => mapping(uint256 => Candidate)) private _candidates; // electionId => candidateId => Candidate
    mapping(uint256 => Session) private _sessions; // sessionId => Session
    mapping(uint256 => uint256[]) private _electionSessions; // electionId => sessionIds
    mapping(uint256 => mapping(address => bool)) private _eligible; // electionId => wallet => registered
    mapping(uint256 => mapping(address => bool)) private _hasVoted; // electionId => wallet => voted
    mapping(uint256 => mapping(uint256 => Commitment)) private _commitments; // electionId => version => Commitment

    // ------------------------------------------------------------------ events

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event AdminAdded(address indexed account, address indexed by);
    event AdminRemoved(address indexed account, address indexed by);

    event ElectionCreated(
        uint256 indexed electionId,
        bytes32 metadataHash,
        EligibilityMode mode,
        uint64 startTime,
        uint64 endTime,
        address indexed createdBy
    );
    event ElectionUpdated(
        uint256 indexed electionId,
        bytes32 metadataHash,
        EligibilityMode mode,
        uint64 startTime,
        uint64 endTime,
        address indexed by
    );
    event ElectionStatusChanged(uint256 indexed electionId, Status from, Status to, address indexed by);

    event CandidateAdded(uint256 indexed electionId, uint256 indexed candidateId, bytes32 metadataHash, address by);
    event CandidateUpdated(uint256 indexed electionId, uint256 indexed candidateId, bytes32 metadataHash, address by);
    event CandidateRemoved(uint256 indexed electionId, uint256 indexed candidateId, address by);

    event VoterRegistered(uint256 indexed electionId, address indexed voter, address by);
    event VoterRevoked(uint256 indexed electionId, address indexed voter, address by);

    event SessionCreated(
        uint256 indexed sessionId,
        uint256 indexed electionId,
        bytes32 metadataHash,
        uint64 startTime,
        uint64 endTime,
        address by
    );
    event SessionUpdated(
        uint256 indexed sessionId,
        uint256 indexed electionId,
        bytes32 metadataHash,
        uint64 startTime,
        uint64 endTime,
        address by
    );
    event SessionStatusChanged(
        uint256 indexed sessionId,
        uint256 indexed electionId,
        Status from,
        Status to,
        address by
    );

    event VoteCast(
        uint256 indexed electionId,
        uint256 indexed sessionId,
        address indexed voter,
        uint256 candidateId
    );

    event CommitmentSubmitted(
        uint256 indexed electionId,
        uint256 indexed version,
        uint256 indexed sessionId,
        bytes32 sha256Hash,
        uint256 recordCount,
        uint256 upToBlock,
        address submittedBy
    );

    // ------------------------------------------------------------------ errors

    error NotOwner();
    error NotPendingOwner();
    error NotAdmin();
    error ZeroAddress();
    error AlreadyAdmin();
    error NotAnAdmin();
    error ElectionNotFound();
    error SessionNotFound();
    error CandidateNotFound();
    error InvalidStatus(Status current);
    error InvalidTimeWindow();
    error InvalidHash();
    error TooManyCandidates();
    error NotEnoughCandidates();
    error BatchTooLarge();
    error VotingNotOpen();
    error SessionNotOpen();
    error OutsideVotingWindow();
    error NotEligible();
    error AlreadyVoted();
    error SessionElectionMismatch();
    error InvalidCommitmentScope();

    // ------------------------------------------------------------------ modifiers

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyAdmin() {
        if (!isAdmin(msg.sender)) revert NotAdmin();
        _;
    }

    modifier electionExists(uint256 electionId) {
        if (electionId == 0 || electionId > electionCount) revert ElectionNotFound();
        _;
    }

    modifier sessionExists(uint256 sessionId) {
        if (sessionId == 0 || sessionId > sessionCount) revert SessionNotFound();
        _;
    }

    // ------------------------------------------------------------------ constructor

    /// @param initialOwner The dedicated administrator wallet that owns the contract.
    ///        Pass address(0) to make the deploying wallet the owner.
    constructor(address initialOwner) {
        address o = initialOwner == address(0) ? msg.sender : initialOwner;
        owner = o;
        emit OwnershipTransferred(address(0), o);
    }

    // ================================================================== access control

    function isAdmin(address account) public view returns (bool) {
        return account == owner || _admins[account];
    }

    function getAdmins() external view returns (address[] memory) {
        return _adminList;
    }

    function addAdmin(address account) external onlyOwner {
        if (account == address(0)) revert ZeroAddress();
        if (_admins[account] || account == owner) revert AlreadyAdmin();
        _admins[account] = true;
        _adminList.push(account);
        emit AdminAdded(account, msg.sender);
    }

    function removeAdmin(address account) external onlyOwner {
        if (!_admins[account]) revert NotAnAdmin();
        _admins[account] = false;
        uint256 n = _adminList.length;
        for (uint256 i = 0; i < n; i++) {
            if (_adminList[i] == account) {
                _adminList[i] = _adminList[n - 1];
                _adminList.pop();
                break;
            }
        }
        emit AdminRemoved(account, msg.sender);
    }

    /// @notice Step 1 of 2: the current owner nominates a new owner.
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    /// @notice Step 2 of 2: the nominated wallet accepts ownership.
    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        address previous = owner;
        owner = pendingOwner;
        pendingOwner = address(0);
        // The new owner is implicitly an admin; drop a redundant explicit admin entry.
        if (_admins[owner]) {
            _admins[owner] = false;
            uint256 n = _adminList.length;
            for (uint256 i = 0; i < n; i++) {
                if (_adminList[i] == owner) {
                    _adminList[i] = _adminList[n - 1];
                    _adminList.pop();
                    break;
                }
            }
        }
        emit OwnershipTransferred(previous, owner);
    }

    // ================================================================== elections

    function createElection(
        bytes32 metadataHash,
        uint64 startTime,
        uint64 endTime,
        EligibilityMode mode
    ) external onlyAdmin returns (uint256 electionId) {
        if (metadataHash == bytes32(0)) revert InvalidHash();
        if (endTime <= startTime || endTime <= block.timestamp) revert InvalidTimeWindow();

        electionId = ++electionCount;
        Election storage e = _elections[electionId];
        e.id = electionId;
        e.metadataHash = metadataHash;
        e.startTime = startTime;
        e.endTime = endTime;
        e.createdAt = uint64(block.timestamp);
        e.createdBlock = uint64(block.number);
        e.mode = mode;
        e.status = Status.DRAFT;
        e.createdBy = msg.sender;

        emit ElectionCreated(electionId, metadataHash, mode, startTime, endTime, msg.sender);
    }

    /// @notice Election configuration can only change while the election is a DRAFT.
    function updateElection(
        uint256 electionId,
        bytes32 metadataHash,
        uint64 startTime,
        uint64 endTime,
        EligibilityMode mode
    ) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.DRAFT) revert InvalidStatus(e.status);
        if (metadataHash == bytes32(0)) revert InvalidHash();
        if (endTime <= startTime || endTime <= block.timestamp) revert InvalidTimeWindow();
        // Existing sessions must still fit inside the new election window.
        uint256[] storage ids = _electionSessions[electionId];
        for (uint256 i = 0; i < ids.length; i++) {
            Session storage s = _sessions[ids[i]];
            if (s.startTime < startTime || s.endTime > endTime) revert InvalidTimeWindow();
        }
        e.metadataHash = metadataHash;
        e.startTime = startTime;
        e.endTime = endTime;
        e.mode = mode;
        emit ElectionUpdated(electionId, metadataHash, mode, startTime, endTime, msg.sender);
    }

    /// @notice DRAFT -> SCHEDULED. Locks the configuration. Requires at least two active candidates.
    function scheduleElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.DRAFT) revert InvalidStatus(e.status);
        if (e.activeCandidateCount < 2) revert NotEnoughCandidates();
        if (e.endTime <= block.timestamp) revert InvalidTimeWindow();
        _setElectionStatus(e, Status.SCHEDULED);
    }

    /// @notice SCHEDULED -> DRAFT, so a scheduled (not yet opened) election can be corrected.
    function unscheduleElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.SCHEDULED) revert InvalidStatus(e.status);
        _setElectionStatus(e, Status.DRAFT);
    }

    /// @notice SCHEDULED -> OPEN. Only once the start time has been reached and before the end time.
    function openElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.SCHEDULED) revert InvalidStatus(e.status);
        if (block.timestamp < e.startTime || block.timestamp >= e.endTime) revert OutsideVotingWindow();
        _setElectionStatus(e, Status.OPEN);
    }

    /// @notice OPEN -> PAUSED.
    function pauseElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.OPEN) revert InvalidStatus(e.status);
        _setElectionStatus(e, Status.PAUSED);
    }

    /// @notice PAUSED -> OPEN (only before the end time).
    function resumeElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.PAUSED) revert InvalidStatus(e.status);
        if (block.timestamp >= e.endTime) revert OutsideVotingWindow();
        _setElectionStatus(e, Status.OPEN);
    }

    /// @notice OPEN or PAUSED -> CLOSED. No more votes can ever be accepted.
    function closeElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.OPEN && e.status != Status.PAUSED) revert InvalidStatus(e.status);
        _setElectionStatus(e, Status.CLOSED);
    }

    /// @notice CLOSED -> FINALIZED. Results become final.
    function finalizeElection(uint256 electionId) external onlyAdmin electionExists(electionId) {
        Election storage e = _elections[electionId];
        if (e.status != Status.CLOSED) revert InvalidStatus(e.status);
        e.finalizedAt = uint64(block.timestamp);
        _setElectionStatus(e, Status.FINALIZED);
    }

    function _setElectionStatus(Election storage e, Status to) private {
        Status from = e.status;
        e.status = to;
        emit ElectionStatusChanged(e.id, from, to, msg.sender);
    }

    // ================================================================== candidates

    function addCandidate(uint256 electionId, bytes32 metadataHash)
        external
        onlyAdmin
        electionExists(electionId)
        returns (uint256 candidateId)
    {
        Election storage e = _elections[electionId];
        if (e.status != Status.DRAFT) revert InvalidStatus(e.status);
        if (metadataHash == bytes32(0)) revert InvalidHash();
        if (e.candidateCount >= MAX_CANDIDATES) revert TooManyCandidates();
        candidateId = ++e.candidateCount;
        e.activeCandidateCount++;
        _candidates[electionId][candidateId] = Candidate({
            id: candidateId,
            metadataHash: metadataHash,
            active: true,
            votes: 0
        });
        emit CandidateAdded(electionId, candidateId, metadataHash, msg.sender);
    }

    function updateCandidate(uint256 electionId, uint256 candidateId, bytes32 metadataHash)
        external
        onlyAdmin
        electionExists(electionId)
    {
        Election storage e = _elections[electionId];
        if (e.status != Status.DRAFT) revert InvalidStatus(e.status);
        if (metadataHash == bytes32(0)) revert InvalidHash();
        Candidate storage c = _candidates[electionId][candidateId];
        if (c.id == 0 || !c.active) revert CandidateNotFound();
        c.metadataHash = metadataHash;
        emit CandidateUpdated(electionId, candidateId, metadataHash, msg.sender);
    }

    /// @notice Candidate ids are never reused; a removed candidate is only marked inactive.
    function removeCandidate(uint256 electionId, uint256 candidateId)
        external
        onlyAdmin
        electionExists(electionId)
    {
        Election storage e = _elections[electionId];
        if (e.status != Status.DRAFT) revert InvalidStatus(e.status);
        Candidate storage c = _candidates[electionId][candidateId];
        if (c.id == 0 || !c.active) revert CandidateNotFound();
        c.active = false;
        e.activeCandidateCount--;
        emit CandidateRemoved(electionId, candidateId, msg.sender);
    }

    // ================================================================== voter eligibility

    /// @notice Register wallets for a REGISTERED_WALLET election (allowed until the election closes).
    function registerVoters(uint256 electionId, address[] calldata voters)
        external
        onlyAdmin
        electionExists(electionId)
    {
        Election storage e = _elections[electionId];
        if (e.status == Status.CLOSED || e.status == Status.FINALIZED) revert InvalidStatus(e.status);
        if (voters.length > MAX_BATCH) revert BatchTooLarge();
        for (uint256 i = 0; i < voters.length; i++) {
            address v = voters[i];
            if (v == address(0)) revert ZeroAddress();
            if (!_eligible[electionId][v]) {
                _eligible[electionId][v] = true;
                e.registeredVoterCount++;
                emit VoterRegistered(electionId, v, msg.sender);
            }
        }
    }

    /// @notice Revoke registrations. Only allowed before voting starts (DRAFT or SCHEDULED).
    function revokeVoters(uint256 electionId, address[] calldata voters)
        external
        onlyAdmin
        electionExists(electionId)
    {
        Election storage e = _elections[electionId];
        if (e.status != Status.DRAFT && e.status != Status.SCHEDULED) revert InvalidStatus(e.status);
        if (voters.length > MAX_BATCH) revert BatchTooLarge();
        for (uint256 i = 0; i < voters.length; i++) {
            address v = voters[i];
            if (_eligible[electionId][v]) {
                _eligible[electionId][v] = false;
                e.registeredVoterCount--;
                emit VoterRevoked(electionId, v, msg.sender);
            }
        }
    }

    // ================================================================== sessions

    function createSession(uint256 electionId, bytes32 metadataHash, uint64 startTime, uint64 endTime)
        external
        onlyAdmin
        electionExists(electionId)
        returns (uint256 sessionId)
    {
        Election storage e = _elections[electionId];
        if (e.status == Status.CLOSED || e.status == Status.FINALIZED) revert InvalidStatus(e.status);
        if (metadataHash == bytes32(0)) revert InvalidHash();
        _checkSessionWindow(e, startTime, endTime);

        sessionId = ++sessionCount;
        Session storage s = _sessions[sessionId];
        s.id = sessionId;
        s.electionId = electionId;
        s.metadataHash = metadataHash;
        s.startTime = startTime;
        s.endTime = endTime;
        s.createdAt = uint64(block.timestamp);
        s.status = Status.DRAFT;
        s.createdBy = msg.sender;
        _electionSessions[electionId].push(sessionId);
        e.sessionCount++;
        emit SessionCreated(sessionId, electionId, metadataHash, startTime, endTime, msg.sender);
    }

    function updateSession(uint256 sessionId, bytes32 metadataHash, uint64 startTime, uint64 endTime)
        external
        onlyAdmin
        sessionExists(sessionId)
    {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.DRAFT) revert InvalidStatus(s.status);
        if (metadataHash == bytes32(0)) revert InvalidHash();
        _checkSessionWindow(_elections[s.electionId], startTime, endTime);
        s.metadataHash = metadataHash;
        s.startTime = startTime;
        s.endTime = endTime;
        emit SessionUpdated(sessionId, s.electionId, metadataHash, startTime, endTime, msg.sender);
    }

    function _checkSessionWindow(Election storage e, uint64 startTime, uint64 endTime) private view {
        if (endTime <= startTime || endTime <= block.timestamp) revert InvalidTimeWindow();
        if (startTime < e.startTime || endTime > e.endTime) revert InvalidTimeWindow();
    }

    /// @notice DRAFT -> SCHEDULED.
    function scheduleSession(uint256 sessionId) external onlyAdmin sessionExists(sessionId) {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.DRAFT) revert InvalidStatus(s.status);
        Status es = _elections[s.electionId].status;
        if (es == Status.CLOSED || es == Status.FINALIZED) revert InvalidStatus(es);
        if (s.endTime <= block.timestamp) revert InvalidTimeWindow();
        _setSessionStatus(s, Status.SCHEDULED);
    }

    /// @notice SCHEDULED -> OPEN. The election must be OPEN and the session window must have started.
    function openSession(uint256 sessionId) external onlyAdmin sessionExists(sessionId) {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.SCHEDULED) revert InvalidStatus(s.status);
        if (_elections[s.electionId].status != Status.OPEN) revert VotingNotOpen();
        if (block.timestamp < s.startTime || block.timestamp >= s.endTime) revert OutsideVotingWindow();
        _setSessionStatus(s, Status.OPEN);
    }

    /// @notice OPEN -> PAUSED.
    function pauseSession(uint256 sessionId) external onlyAdmin sessionExists(sessionId) {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.OPEN) revert InvalidStatus(s.status);
        _setSessionStatus(s, Status.PAUSED);
    }

    /// @notice PAUSED -> OPEN.
    function resumeSession(uint256 sessionId) external onlyAdmin sessionExists(sessionId) {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.PAUSED) revert InvalidStatus(s.status);
        if (_elections[s.electionId].status != Status.OPEN) revert VotingNotOpen();
        if (block.timestamp >= s.endTime) revert OutsideVotingWindow();
        _setSessionStatus(s, Status.OPEN);
    }

    /// @notice SCHEDULED, OPEN or PAUSED -> CLOSED.
    function closeSession(uint256 sessionId) external onlyAdmin sessionExists(sessionId) {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.SCHEDULED && s.status != Status.OPEN && s.status != Status.PAUSED) {
            revert InvalidStatus(s.status);
        }
        _setSessionStatus(s, Status.CLOSED);
    }

    /// @notice CLOSED -> FINALIZED.
    function finalizeSession(uint256 sessionId) external onlyAdmin sessionExists(sessionId) {
        Session storage s = _sessions[sessionId];
        if (s.status != Status.CLOSED) revert InvalidStatus(s.status);
        _setSessionStatus(s, Status.FINALIZED);
    }

    function _setSessionStatus(Session storage s, Status to) private {
        Status from = s.status;
        s.status = to;
        emit SessionStatusChanged(s.id, s.electionId, from, to, msg.sender);
    }

    // ================================================================== voting

    /// @notice Cast the caller's single vote for `electionId` during the open session `sessionId`.
    function vote(uint256 electionId, uint256 sessionId, uint256 candidateId)
        external
        electionExists(electionId)
        sessionExists(sessionId)
    {
        Election storage e = _elections[electionId];
        Session storage s = _sessions[sessionId];
        if (s.electionId != electionId) revert SessionElectionMismatch();
        if (e.status != Status.OPEN) revert VotingNotOpen();
        if (s.status != Status.OPEN) revert SessionNotOpen();
        if (
            block.timestamp < e.startTime ||
            block.timestamp >= e.endTime ||
            block.timestamp < s.startTime ||
            block.timestamp >= s.endTime
        ) revert OutsideVotingWindow();
        if (e.mode == EligibilityMode.REGISTERED_WALLET && !_eligible[electionId][msg.sender]) {
            revert NotEligible();
        }
        if (_hasVoted[electionId][msg.sender]) revert AlreadyVoted();
        Candidate storage c = _candidates[electionId][candidateId];
        if (c.id == 0 || !c.active) revert CandidateNotFound();

        // Effects only; no external calls.
        _hasVoted[electionId][msg.sender] = true;
        c.votes++;
        s.votes++;
        e.totalVotes++;

        emit VoteCast(electionId, sessionId, msg.sender, candidateId);
    }

    // ================================================================== integrity commitments

    /// @notice Anchor a SHA-256 commitment of the off-chain vote records. Append-only.
    /// @param sessionId 0 for the whole election, otherwise a session of this election.
    /// @param upToBlock Only votes mined in blocks <= upToBlock are covered by this commitment.
    function submitCommitment(
        uint256 electionId,
        uint256 sessionId,
        bytes32 sha256Hash,
        uint256 recordCount,
        uint256 upToBlock
    ) external onlyAdmin electionExists(electionId) returns (uint256 version) {
        if (sha256Hash == bytes32(0)) revert InvalidHash();
        if (upToBlock > block.number) revert InvalidCommitmentScope();
        if (sessionId != 0) {
            if (sessionId > sessionCount || _sessions[sessionId].electionId != electionId) {
                revert InvalidCommitmentScope();
            }
        }
        Election storage e = _elections[electionId];
        version = ++e.commitmentCount;
        _commitments[electionId][version] = Commitment({
            version: version,
            sessionId: sessionId,
            sha256Hash: sha256Hash,
            recordCount: recordCount,
            upToBlock: upToBlock,
            timestamp: uint64(block.timestamp),
            blockNumber: uint64(block.number),
            submittedBy: msg.sender
        });
        emit CommitmentSubmitted(electionId, version, sessionId, sha256Hash, recordCount, upToBlock, msg.sender);
    }

    /// @notice SHA-256 using the EVM precompile (address 0x02).
    function computeSha256(bytes calldata data) external pure returns (bytes32) {
        return sha256(data);
    }

    /// @notice Recompute SHA-256 of `canonicalDocument` on-chain and compare with a stored commitment.
    function verifyCommitmentPreimage(uint256 electionId, uint256 version, bytes calldata canonicalDocument)
        external
        view
        returns (bool matches, bytes32 computed, bytes32 stored)
    {
        Commitment storage c = _commitments[electionId][version];
        stored = c.sha256Hash;
        computed = sha256(canonicalDocument);
        matches = stored != bytes32(0) && computed == stored;
    }

    // ================================================================== views

    function getElection(uint256 electionId) external view electionExists(electionId) returns (Election memory) {
        return _elections[electionId];
    }

    function getCandidate(uint256 electionId, uint256 candidateId) external view returns (Candidate memory) {
        Candidate memory c = _candidates[electionId][candidateId];
        if (c.id == 0) revert CandidateNotFound();
        return c;
    }

    /// @notice All candidate ids ever issued for the election (inactive ones included, flagged).
    function getCandidates(uint256 electionId)
        external
        view
        electionExists(electionId)
        returns (Candidate[] memory list)
    {
        uint256 n = _elections[electionId].candidateCount;
        list = new Candidate[](n);
        for (uint256 i = 0; i < n; i++) {
            list[i] = _candidates[electionId][i + 1];
        }
    }

    function getSession(uint256 sessionId) external view sessionExists(sessionId) returns (Session memory) {
        return _sessions[sessionId];
    }

    function getElectionSessionIds(uint256 electionId) external view returns (uint256[] memory) {
        return _electionSessions[electionId];
    }

    function getCommitment(uint256 electionId, uint256 version) external view returns (Commitment memory) {
        return _commitments[electionId][version];
    }

    function isEligible(uint256 electionId, address voter) public view returns (bool) {
        Election storage e = _elections[electionId];
        if (e.id == 0) return false;
        if (e.mode == EligibilityMode.OPEN_WALLET) return true;
        return _eligible[electionId][voter];
    }

    function isRegistered(uint256 electionId, address voter) external view returns (bool) {
        return _eligible[electionId][voter];
    }

    function hasVoted(uint256 electionId, address voter) external view returns (bool) {
        return _hasVoted[electionId][voter];
    }

    /// @notice Convenience check for user interfaces. The `vote` function enforces the same rules.
    function canVote(uint256 electionId, uint256 sessionId, address voter)
        external
        view
        returns (bool ok, string memory reason)
    {
        if (electionId == 0 || electionId > electionCount) return (false, "Election not found");
        if (sessionId == 0 || sessionId > sessionCount) return (false, "Session not found");
        Election storage e = _elections[electionId];
        Session storage s = _sessions[sessionId];
        if (s.electionId != electionId) return (false, "Session belongs to another election");
        if (e.status != Status.OPEN) return (false, "Election is not open");
        if (s.status != Status.OPEN) return (false, "Session is not open");
        if (block.timestamp < s.startTime || block.timestamp < e.startTime) return (false, "Voting has not started");
        if (block.timestamp >= s.endTime || block.timestamp >= e.endTime) return (false, "Voting period has ended");
        if (!isEligible(electionId, voter)) return (false, "Wallet is not registered for this election");
        if (_hasVoted[electionId][voter]) return (false, "Wallet has already voted in this election");
        return (true, "");
    }
}
